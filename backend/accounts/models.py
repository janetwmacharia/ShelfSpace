
from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):

    class Role(models.TextChoices):
        ADMIN = "ADMIN", "Administrator"
        VENDOR = "VENDOR", "Vendor"
        RIDER = "RIDER", "Rider"

    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.VENDOR
    )

    phone_number = models.CharField(
        max_length=15,
        blank=True
    )

    def __str__(self):
        return f"{self.username} - {self.role}"
