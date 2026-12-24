from django.contrib.auth import authenticate
from django.db import IntegrityError, transaction
from django.db.models import Sum
from rest_framework import generics, permissions, status
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from apps.notification.services import send_password_link
from apps.User.deletion import RECOVERY_DAYS, deletes_at, keep_account, running_errands, start_deletion
from apps.User.models import AgentProfile, User
from apps.User.serializer import UserSerializer
from apps.wallet.models import Withdrawal
from apps.wallet.services import user_wallet
from backend.api_exceptions import AccountBeingDeleted

from .serializer import (
    DeleteAccountSerializer,
    LoginSerializer,
    LogoutSerializer,
    PasswordChangeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    RegisterSerializer,
)
from .sessions import end_sessions


def token_response(user, status_code=status.HTTP_200_OK):
    refresh = RefreshToken.for_user(user)
    return Response(
        {
            "access": str(refresh.access_token),
            "refresh": str(refresh),
            "user": UserSerializer(user).data,
        },
        status=status_code,
    )


class AuthThrottleMixin:
    permission_classes = [permissions.AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


class RegisterView(AuthThrottleMixin, APIView):
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    email=data["email"],
                    password=data["password"],
                    first_name=data["first_name"],
                    last_name=data["last_name"],
                    phone_number=data.get("phone_number"),
                    user_type=data["user_type"],
                )
                user_wallet(user.id)
                if user.is_agent:
                    AgentProfile.objects.create(user=user)
        except IntegrityError:
            # Two sign-ups racing for the same email or phone.
            raise ValidationError({"email": "An account with this email or phone already exists."})
        return token_response(user, status.HTTP_201_CREATED)


class LoginView(AuthThrottleMixin, APIView):
    """An account that is being deleted answers 409 `account_being_deleted`, with the date and
    whether it can still be kept. Signing in with `restore` keeps it."""

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].lower()
        password = serializer.validated_data["password"]
        user = authenticate(request, username=email, password=password)
        if user is None:
            user = User.objects.filter(email=email, is_active=False).first()
            if user is None or not user.check_password(password):
                raise AuthenticationFailed("Email or password is incorrect.")
            if user.state == "suspended":
                raise AuthenticationFailed("This account is suspended. Contact support@tsumi.app.")
            if not (serializer.validated_data["restore"] and keep_account(user)):
                raise AccountBeingDeleted(user.deletion)
            user.refresh_from_db()
        return token_response(user)


class LogoutView(APIView):
    def post(self, request):
        serializer = LogoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            token = RefreshToken(serializer.validated_data["refresh"])
            if str(token["user_id"]) != str(request.user.id):
                raise ValidationError({"refresh": "This token belongs to another account."})
            token.blacklist()
        except TokenError:
            pass  # already expired or blacklisted: the session is over either way
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(generics.RetrieveUpdateAPIView):
    serializer_class = UserSerializer

    def get_object(self):
        return User.objects.select_related("agent_profile").get(pk=self.request.user.pk)


class PasswordChangeView(APIView):
    def post(self, request):
        serializer = PasswordChangeSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        request.user.set_password(serializer.validated_data["new_password"])
        request.user.save(update_fields=["password"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class DeleteAccountView(APIView):
    """
    GET  /auth/delete-account/   when it would happen, and what has to be settled first
    POST /auth/delete-account/   {password, network?, momo_number?, leave_money?}: 200 with {deletes_at}

    The account is off from that moment. What is in the wallet goes to the mobile money number,
    or stays behind with `leave_money`. 400 when there is money and neither is given, 409 while
    an errand is running.
    """

    throttle_scope = "auth"

    def get_throttles(self):
        return [ScopedRateThrottle()] if self.request.method == "POST" else []

    def get(self, request):
        wallet = user_wallet(request.user.id)
        pending = wallet.withdrawals.filter(status=Withdrawal.Status.PENDING).aggregate(total=Sum("amount_pesewas"))
        return Response(
            {
                "recovery_days": RECOVERY_DAYS,
                "deletes_at": deletes_at(),
                "balance_pesewas": wallet.balance_pesewas,
                "pending_withdrawals_pesewas": pending["total"] or 0,
                "running_errands": running_errands(request.user).values("id", "title", "status"),
            }
        )

    def post(self, request):
        serializer = DeleteAccountSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        del data["password"]
        deletion = start_deletion(request.user, asked_by=request.user, **data)
        return Response({"deletes_at": deletion.due_at})


class PasswordResetRequestView(AuthThrottleMixin, APIView):
    """Answers the same whether or not the account exists."""

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.select_related("deletion").filter(email=serializer.validated_data["email"].lower()).first()
        if user and user.can_get_in:
            send_password_link(user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordResetConfirmView(AuthThrottleMixin, APIView):
    """Sets the new password and signs the account out everywhere."""

    @transaction.atomic
    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        end_sessions(user)
        return Response(status=status.HTTP_204_NO_CONTENT)
