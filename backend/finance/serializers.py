
from rest_framework import serializers

from .models import Expense


class ExpenseSerializer(serializers.ModelSerializer):

    recorded_by_username = serializers.CharField(
        source="recorded_by.username",
        read_only=True
    )

    class Meta:
        model = Expense

        fields = [
            "id",
            "description",
            "category",
            "amount",
            "payment_method",
            "expense_date",
            "payee",
            "reference",
            "notes",
            "recorded_by",
            "recorded_by_username",
            "created_at",
        ]

        read_only_fields = [
            "id",
            "recorded_by",
            "recorded_by_username",
            "created_at",
        ]
