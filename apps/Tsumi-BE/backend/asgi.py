import os

from channels.routing import ProtocolTypeRouter
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "backend.settings")

# Loads the apps, so it must run before the consumer imports models.
http = get_asgi_application()

from apps.chat.consumers import RealtimeConsumer  # noqa: E402

application = ProtocolTypeRouter({"http": http, "websocket": RealtimeConsumer.as_asgi()})
