
from django.core.exceptions import ValidationError as DjangoValidationError

from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.permissions import BasePermission, IsAuthenticated
from rest_framework.response import Response

from .models import (
    Vendor,
    Shelf,
    ShelfAllocation,
    Product,
    StockMovement,
    StockIntake,
    StockIntakeItem,
)

from .serializers import (
    VendorSerializer,
    ShelfSerializer,
    ShelfAllocationSerializer,
    ProductSerializer,
    StockMovementSerializer,
    StockIntakeSerializer,
    StockIntakeItemSerializer,
)

from .services import verify_stock_intake


# --------------------------------------------------
# PERMISSIONS
# --------------------------------------------------

def is_management(user):
    return user.is_authenticated and (
        user.is_superuser or user.role == "ADMIN"
    )


class IsManagement(BasePermission):
    def has_permission(self, request, view):
        return is_management(request.user)


class ManagementOrVendorReadOnly(BasePermission):
    """
    Management has full access.
    Vendors can only view permitted records.
    """

    def has_permission(self, request, view):
        user = request.user

        if not user.is_authenticated:
            return False

        if is_management(user):
            return True

        return (
            user.role == "VENDOR"
            and request.method in ("GET", "HEAD", "OPTIONS")
        )


class ManagementOrVendorCreateReadOnly(BasePermission):
    """
    Management has full access.
    Vendors can view and create, but cannot update or delete.
    """

    def has_permission(self, request, view):
        user = request.user

        if not user.is_authenticated:
            return False

        if is_management(user):
            return True

        return (
            user.role == "VENDOR"
            and request.method in ("GET", "HEAD", "OPTIONS", "POST")
        )


class ManagementOrVendor(BasePermission):
    """
    Management and vendors may access the endpoint.
    Use only where additional queryset and action restrictions
    are applied.
    """

    def has_permission(self, request, view):
        user = request.user

        return (
            user.is_authenticated
            and (is_management(user) or user.role == "VENDOR")
        )


# --------------------------------------------------
# VENDOR MANAGEMENT
# --------------------------------------------------

class VendorViewSet(viewsets.ModelViewSet):
    serializer_class = VendorSerializer
    permission_classes = [IsAuthenticated, IsManagement]
    queryset = Vendor.objects.all()


# --------------------------------------------------
# SHELF MANAGEMENT
# --------------------------------------------------

class ShelfViewSet(viewsets.ModelViewSet):
    serializer_class = ShelfSerializer
    permission_classes = [
        IsAuthenticated,
        ManagementOrVendorReadOnly,
    ]

    def get_queryset(self):
        queryset = Shelf.objects.all()

        if is_management(self.request.user):
            return queryset

        # Vendors see only shelves currently allocated to them.
        own_active_allocations = ShelfAllocation.objects.filter(
            vendor__user=self.request.user,
            allocation_end_date__isnull=True,
        ).values("shelf_id")

        return queryset.filter(
            pk__in=own_active_allocations
        )


class ShelfAllocationViewSet(viewsets.ModelViewSet):
    serializer_class = ShelfAllocationSerializer
    permission_classes = [
        IsAuthenticated,
        ManagementOrVendorReadOnly,
    ]

    def get_queryset(self):
        queryset = ShelfAllocation.objects.select_related(
            "vendor", "shelf"
        )

        if is_management(self.request.user):
            return queryset

        # Vendors can see their own allocation history only.
        return queryset.filter(
            vendor__user=self.request.user
        )


# --------------------------------------------------
# PRODUCT AND INVENTORY MANAGEMENT
# --------------------------------------------------

class ProductViewSet(viewsets.ModelViewSet):
    serializer_class = ProductSerializer
    permission_classes = [
        IsAuthenticated,
        ManagementOrVendorReadOnly,
    ]

    def get_queryset(self):
        queryset = Product.objects.select_related(
            "vendor", "shelf"
        )

        if is_management(self.request.user):
            return queryset

        return queryset.filter(
            vendor__user=self.request.user
        )


# --------------------------------------------------
# STOCK MOVEMENT HISTORY
# --------------------------------------------------

class StockMovementViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = StockMovementSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        queryset = StockMovement.objects.select_related(
            "product", "recorded_by"
        )

        if is_management(self.request.user):
            return queryset

        if self.request.user.role == "VENDOR":
            return queryset.filter(
                product__vendor__user=self.request.user
            )

        return queryset.none()


# --------------------------------------------------
# STOCK INTAKE MANAGEMENT
# --------------------------------------------------

class StockIntakeViewSet(viewsets.ModelViewSet):
    serializer_class = StockIntakeSerializer
    permission_classes = [
        IsAuthenticated,
        ManagementOrVendorCreateReadOnly,
    ]

    def get_queryset(self):
        queryset = StockIntake.objects.select_related(
            "vendor", "submitted_by", "verified_by"
        )

        if is_management(self.request.user):
            return queryset

        if self.request.user.role == "VENDOR":
            return queryset.filter(
                vendor__user=self.request.user
            )

        return queryset.none()

    def perform_create(self, serializer):
        user = self.request.user

        if is_management(user):
            serializer.save(submitted_by=user)
            return

        try:
            vendor = user.vendor_profile
        except Vendor.DoesNotExist:
            raise DRFValidationError(
                "Your account does not have a vendor profile."
            )

        # Always use the logged-in vendor's profile.
        # Never trust a vendor ID submitted in the request.
        serializer.save(
            vendor=vendor,
            submitted_by=user,
        )

    @action(detail=True, methods=["post"])
    def verify(self, request, pk=None):
        if not is_management(request.user):
            return Response(
                {"error": "Only management can verify stock."},
                status=status.HTTP_403_FORBIDDEN,
            )

        intake = self.get_object()

        verified_quantities = request.data.get(
            "verified_quantities"
        )

        if not isinstance(verified_quantities, dict):
            return Response(
                {
                    "error": (
                        "Provide verified_quantities as a dictionary "
                        "of intake item IDs and counted quantities."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            intake = verify_stock_intake(
                intake_id=intake.id,
                verified_by=request.user,
                verified_quantities=verified_quantities,
            )

        except DjangoValidationError as exc:
            return Response(
                {"error": exc.messages},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response(
            self.get_serializer(intake).data,
            status=status.HTTP_200_OK,
        )


# --------------------------------------------------
# STOCK INTAKE ITEMS
# --------------------------------------------------

class StockIntakeItemViewSet(viewsets.ModelViewSet):
    serializer_class = StockIntakeItemSerializer
    permission_classes = [
        IsAuthenticated,
        ManagementOrVendorCreateReadOnly,
    ]

    def get_queryset(self):
        queryset = StockIntakeItem.objects.select_related(
            "intake", "product"
        )

        if is_management(self.request.user):
            return queryset

        if self.request.user.role == "VENDOR":
            return queryset.filter(
                intake__vendor__user=self.request.user
            )

        return queryset.none()

    def perform_create(self, serializer):
        user = self.request.user
        intake = serializer.validated_data["intake"]
        product = serializer.validated_data["product"]

        if intake.status != StockIntake.Status.PENDING:
            raise DRFValidationError(
                "Items can only be added to pending stock intakes."
            )

        if intake.vendor_id != product.vendor_id:
            raise DRFValidationError(
                "The product must belong to the intake's vendor."
            )

        if not is_management(user):
            if intake.vendor.user_id != user.id:
                raise DRFValidationError(
                    "You cannot add items to another vendor's intake."
                )

        serializer.save()
