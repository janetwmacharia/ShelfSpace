
from django.urls import path
from .views import login_view, current_user_view

urlpatterns = [
    path("login/", login_view, name="login"),
    path("me/", current_user_view, name="current-user"),
]
