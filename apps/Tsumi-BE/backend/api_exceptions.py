"""Custom DRF API exceptions.

Views and services raise these instead of hand-building error responses, so
every error flows through custom_exception_handler and the single envelope.
"""

from django.utils import timezone
from django.utils.formats import date_format
from rest_framework import status
from rest_framework.exceptions import APIException


class Conflict(APIException):
    """The record is not in a state that allows this action (someone else acted first)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "This record changed. Refresh and try again."
    error_code = "conflict"


class InsufficientFunds(APIException):
    status_code = status.HTTP_402_PAYMENT_REQUIRED
    default_detail = "Your wallet balance is too low for this action."
    error_code = "insufficient_funds"

    def __init__(self, required_pesewas, balance_pesewas):
        super().__init__()
        self.extra_meta = {
            "required_pesewas": required_pesewas,
            "balance_pesewas": balance_pesewas,
            "shortfall_pesewas": max(required_pesewas - balance_pesewas, 0),
        }


class PaymentProviderError(APIException):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_detail = "The payment provider did not respond. No money was taken. Try again."
    error_code = "payment_provider_error"


class AccountBeingDeleted(APIException):
    """The email and password are right, but the account is switched off and waits to be erased."""

    status_code = status.HTTP_409_CONFLICT
    error_code = "account_being_deleted"

    def __init__(self, deletion):
        day = date_format(deletion.due_at, "j F Y")
        if deletion.can_be_kept:
            detail = f"This account will be deleted on {day}. You can still keep it until then."
        elif deletion.due_at > timezone.now():
            detail = f"This account will be deleted on {day}. To keep it, write to support@tsumi.app before then."
        else:
            detail = (
                "This account is being deleted and can't be kept anymore. "
                "If there is still money in it, write to support@tsumi.app."
            )
        super().__init__(detail)
        self.extra_meta = {"deletes_at": deletion.due_at, "can_keep": deletion.can_be_kept}


class EmailNotConfigured(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Email isn't set up on this server yet, so nothing was sent."
    error_code = "email_not_configured"


class PaymentsNotConfigured(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Online payments are not configured on this server."
    error_code = "payments_not_configured"


class FilesNotConfigured(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Photos and voice notes aren't set up on this server yet."
    error_code = "files_not_configured"


class FilesUnavailable(APIException):
    status_code = status.HTTP_502_BAD_GATEWAY
    default_detail = "Photos can't be saved or opened right now. Try again in a minute."
    error_code = "files_unavailable"
