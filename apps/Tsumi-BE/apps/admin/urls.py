from django.urls import path

from apps.geo import views as geo_views

from . import oversight_views, settings_views, views

urlpatterns = [
    path("me/", settings_views.me, name="admin-me"),
    path("stats/", views.stats, name="admin-stats"),
    path("search/", oversight_views.search, name="admin-search"),
    path("report/", oversight_views.report, name="admin-report"),
    path("activity/", oversight_views.StaffActionListView.as_view(), name="admin-activity"),
    # Users and agents
    path("runners/", views.RunnerListView.as_view(), name="admin-runners"),
    path("users/", views.UserListView.as_view(), name="admin-users"),
    path("users/<uuid:pk>/", views.UserDetailView.as_view(), name="admin-user-detail"),
    path("users/<uuid:pk>/suspend/", views.set_user_active, {"active": False}, name="admin-user-suspend"),
    path("users/<uuid:pk>/reactivate/", views.set_user_active, {"active": True}, name="admin-user-reactivate"),
    path("users/<uuid:pk>/delete/", views.user_delete, name="admin-user-delete"),
    path("users/<uuid:pk>/message/", views.user_message, name="admin-user-message"),
    path("users/<uuid:pk>/notes/", views.user_note, name="admin-user-note"),
    path("users/<uuid:pk>/password-link/", views.password_link, name="admin-user-password-link"),
    path("users/<uuid:pk>/kyc/", views.kyc_decision, name="admin-kyc-decision"),
    path("users/<uuid:pk>/kyc/<str:which>/", views.kyc_document, name="admin-kyc-document"),
    path("users/<uuid:pk>/wallet/adjust/", views.wallet_adjust, name="admin-wallet-adjust"),
    path("users/<uuid:pk>/badges/<slug:code>/", views.user_badge, name="admin-user-badge"),
    path("reviews/", oversight_views.ReviewListView.as_view(), name="admin-reviews"),
    path("reviews/<uuid:pk>/remove/", oversight_views.review_act, {"remove": True}, name="admin-review-remove"),
    path("reviews/<uuid:pk>/restore/", oversight_views.review_act, {"remove": False}, name="admin-review-restore"),
    # Errands and disputes
    path("errands/", views.ErrandListView.as_view(), name="admin-errands"),
    path("errands/<uuid:pk>/", views.errand_detail, name="admin-errand-detail"),
    path("errands/<uuid:pk>/notes/", views.errand_note, name="admin-errand-note"),
    path("errands/<uuid:pk>/runners/", views.ErrandRunnersView.as_view(), name="admin-errand-runners"),
    path("errands/<uuid:pk>/assign/", views.errand_assign, name="admin-errand-assign"),
    path("errands/<uuid:pk>/release/", views.errand_step, {"step": "release"}, name="admin-errand-release"),
    path("errands/<uuid:pk>/start/", views.errand_step, {"step": "start"}, name="admin-errand-start"),
    path("errands/<uuid:pk>/deliver/", views.errand_step, {"step": "deliver"}, name="admin-errand-deliver"),
    path("errands/<uuid:pk>/confirm/", views.errand_step, {"step": "confirm"}, name="admin-errand-confirm"),
    path("errands/<uuid:pk>/cancel/", views.errand_cancel, name="admin-errand-cancel"),
    path("errands/<uuid:pk>/dispute/", views.errand_dispute, name="admin-errand-dispute"),
    path("disputes/", views.DisputeListView.as_view(), name="admin-disputes"),
    path("disputes/<uuid:pk>/resolve/", views.dispute_resolve, name="admin-dispute-resolve"),
    # Money
    path("deposits/", views.DepositListView.as_view(), name="admin-deposits"),
    path("deposits/<uuid:pk>/check/", views.deposit_check, name="admin-deposit-check"),
    path("withdrawals/", views.WithdrawalListView.as_view(), name="admin-withdrawals"),
    path("withdrawals/<uuid:pk>/approve/", views.withdrawal_decision, {"approve": True}, name="admin-withdrawal-approve"),
    path("withdrawals/<uuid:pk>/reject/", views.withdrawal_decision, {"approve": False}, name="admin-withdrawal-reject"),
    path("ledger/", views.LedgerListView.as_view(), name="admin-ledger"),
    path("ledger/check/", views.books_check, name="admin-books-check"),
    # Trust
    path("badges/", views.BadgeListView.as_view(), name="admin-badges"),
    path("service-areas/", geo_views.service_areas, name="admin-service-areas"),
    path("service-areas/import/", geo_views.service_area_import, name="admin-service-area-import"),
    path("service-areas/check/", geo_views.service_area_check, name="admin-service-area-check"),
    path("service-areas/<uuid:pk>/", geo_views.service_area_detail, name="admin-service-area-detail"),
    # Announcements, staff and settings
    path("announcements/", settings_views.AnnouncementView.as_view(), name="admin-announcements"),
    path("staff/", settings_views.staff_list, name="admin-staff"),
    path("staff/<uuid:pk>/", settings_views.staff_detail, name="admin-staff-detail"),
    path("staff/<uuid:pk>/link/", settings_views.staff_link, name="admin-staff-link"),
    path("settings/", settings_views.platform_settings, name="admin-settings"),
]
