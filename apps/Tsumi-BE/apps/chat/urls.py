from django.urls import path

from . import views

urlpatterns = [
    path("<uuid:errand_id>/messages/", views.MessagesView.as_view(), name="chat-messages"),
    path("<uuid:errand_id>/upload/", views.UploadView.as_view(), name="chat-upload"),
    path("<uuid:errand_id>/read/", views.ReadView.as_view(), name="chat-read"),
    path("<uuid:errand_id>/call/", views.StartCallView.as_view(), name="chat-call"),
    path("calls/<uuid:call_id>/accept/", views.AcceptCallView.as_view(), name="chat-call-accept"),
    path("calls/<uuid:call_id>/end/", views.EndCallView.as_view(), name="chat-call-end"),
    path("calls/<uuid:call_id>/signal/", views.SignalView.as_view(), name="chat-call-signal"),
]
