from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken


def end_sessions(user):
    """No device can renew its sign-in anymore. What it already has works for up to an hour,
    unless the account is switched off too."""
    BlacklistedToken.objects.bulk_create(
        [BlacklistedToken(token=t) for t in OutstandingToken.objects.filter(user=user, blacklistedtoken=None)],
        ignore_conflicts=True,
    )
