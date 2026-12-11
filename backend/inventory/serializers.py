
from rest_framework import serializers

from .models import (
    Vendor,
    Shelf,
    ShelfAllocation,
    Product,
    StockMovement,
    StockIntake,
    StockIntakeItem,
)

from django.contrib.auth import get_user_model
from django.db import transaction
from rest_framework import serializers

User = get_user_model()


class VendorSerializer(serializers.ModelSerializer):
    username = serializers.CharField(write_only=True)
    password = serializers.CharField(
        write_only=True,
        min_length=8,
        style={"input_type": "password"}
    )

    account_username = serializers.CharField(
    source="user.username",
    read_only=True
)

    class Meta:
        model = Vendor
        fields = [
            "id",
            "username",
            "password",
            "account_username",
            "business_name",
            "business_phone",
            "business_email",
            "business_address",
            "is_active",
            "created_at",
        ]
        read_only_fields = ("id", "created_at")

    def validate_username(self, value):
        if User.objects.filter(username=value).exists():
            raise serializers.ValidationError(
                "This username is already taken."
            )
        return value

    @transaction.atomic
    def create(self, validated_data):
        username = validated_data.pop("username")
        password = validated_data.pop("password")

        user = User.objects.create_user(
            username=username,
            password=password,
            role="VENDOR",
            phone_number=validated_data["business_phone"],
        )

        vendor = Vendor.objects.create(
            user=user,
            **validated_data
        )

        return vendor

class ShelfSerializer(serializers.ModelSerializer):
    class Meta:
        model = Shelf
        fields = "__all__"
        read_only_fields = ("created_at",)


class ShelfAllocationSerializer(serializers.ModelSerializer):
    class Meta:
        model = ShelfAllocation
        fields = "__all__"
        read_only_fields = ("created_at",)

    def validate(self, attrs):
        shelf = attrs.get(
            "shelf",
            self.instance.shelf if self.instance else None
        )
        vendor = attrs.get(
            "vendor",
            self.instance.vendor if self.instance else None
        )
        start_date = attrs.get(
            "allocation_start_date",
            self.instance.allocation_start_date if self.instance else None
        )
        effective_date = attrs.get(
            "rental_effective_date",
            self.instance.rental_effective_date if self.instance else None
        )
        end_date = attrs.get(
            "allocation_end_date",
            self.instance.allocation_end_date if self.instance else None
        )

        if shelf and not shelf.is_active:
            raise serializers.ValidationError({
                "shelf": "This shelf is inactive and cannot be allocated."
            })

        if vendor and not vendor.is_active:
            raise serializers.ValidationError({
                "vendor": "This vendor is inactive and cannot receive a shelf."
            })

        if start_date and effective_date and effective_date < start_date:
            raise serializers.ValidationError({
                "rental_effective_date":
                    "The rental effective date cannot be before the allocation start date."
            })

        if end_date and start_date and end_date < start_date:
            raise serializers.ValidationError({
                "allocation_end_date":
                    "The allocation end date cannot be before the start date."
            })

        if shelf and end_date is None:
            existing_allocation = ShelfAllocation.objects.filter(
                shelf=shelf,
                allocation_end_date__isnull=True
            )

            if self.instance:
                existing_allocation = existing_allocation.exclude(
                    pk=self.instance.pk
                )

            if existing_allocation.exists():
                raise serializers.ValidationError({
                    "shelf": "This shelf is already allocated to another vendor."
                })

        return attrs

class ProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = "__all__"
        read_only_fields = ("quantity", "created_at")


class StockMovementSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockMovement
        fields = "__all__"
        read_only_fields = ("created_at",)


class StockIntakeItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockIntakeItem
        fields = "__all__"
        read_only_fields = ("quantity_verified",)

class StockIntakeSerializer(serializers.ModelSerializer):
    items = StockIntakeItemSerializer(many=True, read_only=True)

    class Meta:
        model = StockIntake
        fields = "__all__"
        read_only_fields = (
            "status",
            "submitted_by",
            "verified_by",
            "verified_at",
            "submitted_at",
        )
        extra_kwargs = {
            "vendor": {"required": False}
        }
