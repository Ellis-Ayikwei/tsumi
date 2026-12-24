from django.urls import include, path

from apps.ApiConnectionStatus.views import ApiConnectionStatusView, HealthCheckView
from apps.stats.views import public_stats_view

urlpatterns = [
    path("", ApiConnectionStatusView.as_view()),
    path("health/", HealthCheckView.as_view()),
    path(
        "tsumi/api/v1/",
        include(
            [
                path("auth/", include("apps.Authentication.urls")),
                path("agents/", include("apps.User.urls")),
                path("errands/", include("apps.errand.urls")),
                path("chat/", include("apps.chat.urls")),
                path("wallet/", include("apps.wallet.urls")),
                path("disputes/", include("apps.dispute.urls")),
                path("notifications/", include("apps.notification.urls")),
                path("trust/", include("apps.trust.urls")),
                path("stats/", public_stats_view, name="public-stats"),
                path("admin/", include("apps.admin.urls")),
            ]
        ),
    ),
]
