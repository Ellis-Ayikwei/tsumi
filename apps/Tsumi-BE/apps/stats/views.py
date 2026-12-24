from django.core.cache import cache
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .services import public_stats

CACHE_SECONDS = 60 * 60


@api_view(["GET"])
@authentication_classes([])
@permission_classes([AllowAny])
def public_stats_view(request):
    """GET /stats/ - rounded totals for the marketing site. No personal data, no exact figures.

    Shared by every visitor through the cache, so traffic here does not reach the tables.
    """
    return Response(cache.get_or_set("stats:public", public_stats, CACHE_SECONDS))
