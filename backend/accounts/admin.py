from django.contrib import admin
from django.contrib.auth.admin import UserAdmin
from .models import User


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + (
        ("ShelfSpace Information", {
            "fields": ("role", "phone_number"),
        }),
    )

    add_fieldsets = UserAdmin.add_fieldsets + (
        ("ShelfSpace Information", {
            "fields": ("role", "phone_number"),
        }),
    )