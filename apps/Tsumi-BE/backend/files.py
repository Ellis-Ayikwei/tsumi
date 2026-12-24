"""Private files, kept in a Cloudflare R2 bucket: the chat's photos and voice notes, and
runners' ID photos.

Every request is a signed link (AWS Signature Version 4, which R2 uses too). Phones send
and fetch the chat's files themselves, so a slow connection never holds an API worker. ID
photos go through the API: it checks what comes in, and only shows them to staff.
"""

import hashlib
import hmac
import logging
import re
from datetime import datetime, timedelta, timezone
from functools import reduce
from urllib.parse import quote, urlencode, urlsplit

import requests
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import Storage

from .api_exceptions import FilesUnavailable

logger = logging.getLogger(__name__)

UPLOAD_LINK_LIFE = timedelta(minutes=10)
OPEN_LINK_LIFE = timedelta(hours=2)


def files_enabled():
    return all((settings.R2_ENDPOINT_URL, settings.R2_BUCKET, settings.R2_ACCESS_KEY_ID, settings.R2_SECRET_ACCESS_KEY))


def chat_folder(sender_id):
    """Everything one person ever sent, so it can be erased with their account."""
    return f"chat/{sender_id}"


def file_key(sender_id, message_id):
    return f"{chat_folder(sender_id)}/{message_id}"


def _sign(method, key, signed_at, life, headers=None, params=None):
    """A link that allows this one request on this one file. R2 refuses it when a signed
    header is missing or has another value."""
    url = urlsplit(f"{settings.R2_ENDPOINT_URL}/{settings.R2_BUCKET}/{key}".rstrip("/"))
    headers = dict(sorted({"host": url.netloc, **(headers or {})}.items()))
    names = ";".join(headers)
    stamp = signed_at.strftime("%Y%m%dT%H%M%SZ")
    scope = [stamp[:8], "auto", "s3", "aws4_request"]
    # The signature covers the names in alphabetical order, capitals first.
    query = urlencode(
        sorted(
            {
                "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
                "X-Amz-Credential": "/".join([settings.R2_ACCESS_KEY_ID, *scope]),
                "X-Amz-Date": stamp,
                "X-Amz-Expires": int(life.total_seconds()),
                "X-Amz-SignedHeaders": names,
                **(params or {}),
            }.items()
        ),
        quote_via=quote,
        safe="",
    )
    lines = [f"{name}:{value}" for name, value in headers.items()]
    request = "\n".join([method, quote(url.path), query, *lines, "", names, "UNSIGNED-PAYLOAD"])
    to_sign = "\n".join(["AWS4-HMAC-SHA256", stamp, "/".join(scope), hashlib.sha256(request.encode()).hexdigest()])
    signature = reduce(
        lambda secret, part: hmac.digest(secret, part.encode(), "sha256"),
        [*scope, to_sign],
        f"AWS4{settings.R2_SECRET_ACCESS_KEY}".encode(),
    )
    return f"{url.scheme}://{url.netloc}{quote(url.path)}?{query}&X-Amz-Signature={signature.hex()}"


def upload_link(key, content_type, size):
    """Where and how a phone puts one file of exactly this type and size, once."""
    headers = {
        "content-type": content_type,
        # A file never changes: a phone may keep its copy, and nobody can replace what was sent.
        "cache-control": "private, max-age=31536000, immutable",
        "if-none-match": "*",
    }
    # Browsers fill in content-length themselves and refuse to be told.
    signed = {**headers, "content-length": str(size)}
    return {"url": _sign("PUT", key, datetime.now(timezone.utc), UPLOAD_LINK_LIFE, signed), "headers": headers}


def open_link(key):
    """Signed on the hour, so the link stays the same until the next one and a phone that
    has the file already does not download it again."""
    on_the_hour = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    return _sign("GET", key, on_the_hour, OPEN_LINK_LIFE)


class BucketStorage(Storage):
    """The bucket as Django's file storage, for the files that go through this server."""

    def _request(self, method, key="", params=None, body=None):
        link = _sign(method, key, datetime.now(timezone.utc), timedelta(minutes=1), params=params)
        try:
            response = requests.request(method, link, data=body, timeout=settings.R2_TIMEOUT_SECONDS)
        except requests.RequestException as exc:
            # Its text has the link in it.
            logger.error("R2 did not answer a %s: %s", method, type(exc).__name__)
            raise FilesUnavailable() from None
        if response.status_code == 404 and key:
            raise FileNotFoundError(key)
        if not response.ok:
            logger.error("R2 refused a %s: HTTP %s", method, response.status_code)
            raise FilesUnavailable()
        return response

    def get_available_name(self, name, max_length=None):
        """Names are random, so this one is free."""
        return name

    def _save(self, name, content):
        self._request("PUT", name, body=b"".join(content.chunks()))
        return name

    def _open(self, name, mode="rb"):
        return ContentFile(self._request("GET", name).content, name)

    def delete(self, name):
        """Deleting a file that is already gone is fine: R2 answers the same."""
        self._request("DELETE", name)

    def listdir(self, path):
        """The first 1,000 files whose name starts with this path."""
        page = self._request("GET", params={"list-type": "2", "prefix": f"{path}/"}).text
        return [], re.findall(rf"<Key>{re.escape(path)}/([^<]+)</Key>", page)
