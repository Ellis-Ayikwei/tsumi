"""What the admin's lists share: finding people, choosing days, and saving a list as a file."""

import csv
import re
import uuid
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from itertools import chain

from django.db.models import Q
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .models import StaffAction, record

# A file is written while the browser waits, and a web worker is stopped after 30 seconds.
# This many rows take well under half of that.
DOWNLOAD_AT_MOST = 50_000

# What spreadsheet programs would run as a formula, unless it is just a number.
_FORMULA = re.compile(r"^[=+\-@\t\r](?![\d.]+$)")


def phone_digits(q):
    """What every way of writing a phone number has in common: it is kept as +233241234567 and
    said as 024 123 4567. Empty when this is no phone number."""
    digits = re.sub(r"[\s()+.-]", "", q)
    return re.sub(r"^(233|0)(?=\d)", "", digits) if digits.isdigit() else ""


def matching_people(q, path=""):
    """Filter for people by any part of their name or email, in any order, or by phone number.
    `path` leads from the filtered rows to the person, for example "customer__"."""
    if digits := phone_digits(q):
        return Q(**{f"{path}phone_number__contains": digits})
    found = Q()
    for word in q.split():
        found &= (
            Q(**{f"{path}first_name__icontains": word})
            | Q(**{f"{path}last_name__icontains": word})
            | Q(**{f"{path}email__icontains": word})
        )
    return found


def matching_payouts(q):
    """Filter for withdrawals by the MoMo transaction ID or the number the money went to."""
    found = Q(payout_reference__icontains=q)
    if digits := phone_digits(q):
        found |= Q(momo_number__contains=digits)
    return found


def id_param(params, name) -> uuid.UUID | None:
    try:
        return uuid.UUID(params[name]) if params.get(name) else None
    except ValueError:
        raise ValidationError({name: "This isn't an id."})


def day_param(params, name) -> date | None:
    try:
        return date.fromisoformat(params[name]) if params.get(name) else None
    except ValueError:
        raise ValidationError({name: "Use a date like 2026-12-23."})


def in_days(rows, field, first=None, last=None):
    """Rows whose `field` falls on these days, both included. Ghana's days are UTC days."""
    if first:
        rows = rows.filter(**{f"{field}__gte": datetime.combine(first, time.min, UTC)})
    if last:
        rows = rows.filter(**{f"{field}__lt": datetime.combine(last + timedelta(days=1), time.min, UTC)})
    return rows


def hundredths(whole) -> Decimal | None:
    """4550 pesewas are 45.50 cedis, exactly, and 480 hundredths of a star are 4.80."""
    return None if whole is None else Decimal(whole).scaleb(-2)


def _cell(value):
    if isinstance(value, datetime):
        return f"{value:%Y-%m-%d %H:%M}"
    if isinstance(value, str) and _FORMULA.match(value):
        return f"'{value}"
    return "" if value is None else value


class _Line:
    """Stands in for the file csv.writer writes to, and hands each line straight back."""

    def write(self, line):
        return line


class Downloadable:
    """For list views. With ?download=1 the answer is a spreadsheet of every row the filters
    match, sent as it is read, and the staff record says who took it."""

    # Whose access opens the list, what its rows are called, and heading -> what to put under it.
    area = ""
    download_name = ""
    columns = {}

    def list(self, request, *args, **kwargs):
        if not request.query_params.get("download"):
            return super().list(request, *args, **kwargs)
        rows = self.get_queryset()
        count = rows.count()
        if count > DOWNLOAD_AT_MOST:
            raise ValidationError(
                f"That is {count:,} {self.download_name}, and a file holds up to {DOWNLOAD_AT_MOST:,}. "
                "Choose fewer days or another filter."
            )
        record(request.user, self.area, StaffAction.Action.DOWNLOADED, text=f"{count:,} {self.download_name}")
        writer = csv.writer(_Line())
        lines = (
            writer.writerow([_cell(value(row)) for value in self.columns.values()])
            for row in rows.iterator(chunk_size=1000)
        )
        name = f"tsumi-{self.download_name}-{timezone.now():%Y-%m-%d}.csv".replace(" ", "-")
        return StreamingHttpResponse(
            # The mark in front tells Excel that the file is UTF-8.
            chain(["\ufeff", writer.writerow(self.columns)], lines),
            content_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{name}"'},
        )
