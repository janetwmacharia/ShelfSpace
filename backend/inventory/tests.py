
from datetime import date

from django.test import TestCase
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from rest_framework.test import APIClient
from django.urls import reverse

from .models import (
    Vendor,
    Shelf,
    ShelfAllocation,
    Product,
    StockIntake,
    StockIntakeItem,
    StockMovement,
)
from .services import verify_stock_intake


User = get_user_model()


class StockIntakeVerificationTests(TestCase):

    def setUp(self):
        self.admin = User.objects.create_user(
            username="manager",
            password="testpass123",
            role="ADMIN"
        )

        self.vendor_user = User.objects.create_user(
            username="vendor1",
            password="testpass123",
            role="VENDOR"
        )

        self.vendor = Vendor.objects.create(
            user=self.vendor_user,
            business_name="Test Fashion Store",
            business_phone="0712345678"
        )

        self.shelf = Shelf.objects.create(
            shelf_code="SH-001"
        )

        ShelfAllocation.objects.create(
            shelf=self.shelf,
            vendor=self.vendor,
            allocation_start_date=date.today(),
            rental_effective_date=date.today()
        )

        self.product = Product.objects.create(
            vendor=self.vendor,
            shelf=self.shelf,
            name="Ladies T-shirt",
            sku="TEST-001",
            quantity=10,
            low_stock_threshold=5,
            selling_price=500
        )

        self.intake = StockIntake.objects.create(
            vendor=self.vendor,
            submitted_by=self.vendor_user
        )

        self.intake_item = StockIntakeItem.objects.create(
            intake=self.intake,
            product=self.product,
            quantity_submitted=20
        )

    def test_verified_stock_updates_inventory(self):
        verify_stock_intake(
            intake_id=self.intake.id,
            verified_by=self.admin,
            verified_quantities={
                self.intake_item.id: 15
            }
        )

        self.product.refresh_from_db()
        self.intake.refresh_from_db()
        self.intake_item.refresh_from_db()

        self.assertEqual(self.product.quantity, 25)
        self.assertEqual(self.intake.status, StockIntake.Status.VERIFIED)
        self.assertEqual(self.intake_item.quantity_verified, 15)

        self.assertEqual(
            StockMovement.objects.filter(
                product=self.product,
                movement_type=StockMovement.MovementType.RECEIVED
            ).count(),
            1
        )

    def test_intake_cannot_be_verified_twice(self):
        verify_stock_intake(
            self.intake.id,
            self.admin,
            {self.intake_item.id: 15}
        )

        with self.assertRaises(ValidationError):
            verify_stock_intake(
                self.intake.id,
                self.admin,
                {self.intake_item.id: 15}
            )

    def test_missing_verified_quantity_is_rejected(self):
        with self.assertRaises(ValidationError):
            verify_stock_intake(
                self.intake.id,
                self.admin,
                {}
            )

        self.product.refresh_from_db()

        self.assertEqual(self.product.quantity, 10)

    def test_negative_verified_quantity_is_rejected(self):
        with self.assertRaises(ValidationError):
            verify_stock_intake(
                self.intake.id,
                self.admin,
                {self.intake_item.id: -5}
            )

        self.product.refresh_from_db()

        self.assertEqual(self.product.quantity, 10)

class VendorPermissionTests(TestCase):

    def setUp(self):
        self.client = APIClient()

        self.vendor_user = User.objects.create_user(
            username="vendor_test",
            password="testpass123",
            role="VENDOR"
        )

        self.admin = User.objects.create_user(
            username="admin_test",
            password="testpass123",
            role="ADMIN"
        )

        self.vendor = Vendor.objects.create(
            user=self.vendor_user,
            business_name="Vendor One",
            business_phone="0711111111"
        )

        self.shelf = Shelf.objects.create(
            shelf_code="V-SH-001"
        )

        self.product = Product.objects.create(
            vendor=self.vendor,
            shelf=self.shelf,
            name="Ladies Dress",
            sku="VENDOR-001",
            quantity=10,
            selling_price=1500
        )

    def test_vendor_can_view_own_products(self):
        self.client.force_authenticate(
            user=self.vendor_user
        )

        response = self.client.get(
            reverse("product-list")
        )

        self.assertEqual(response.status_code, 200)

        product_ids = [
            item["id"] for item in response.data
        ]

        self.assertIn(self.product.id, product_ids)

    def test_vendor_cannot_create_products_directly(self):
        self.client.force_authenticate(
            user=self.vendor_user
        )

        response = self.client.post(
            reverse("product-list"),
            {
                "name": "New T-shirt",
                "sku": "NEW-001",
                "vendor": self.vendor.id,
                "shelf": self.shelf.id,
                "selling_price": "500"
            }
        )

        self.assertEqual(response.status_code, 403)

    def test_vendor_cannot_access_vendor_management(self):
        self.client.force_authenticate(
            user=self.vendor_user
        )

        response = self.client.get(
            reverse("vendor-list")
        )

        self.assertEqual(response.status_code, 403)

    def test_admin_can_access_vendor_management(self):
        self.client.force_authenticate(
            user=self.admin
        )

        response = self.client.get(
            reverse("vendor-list")
        )

        self.assertEqual(response.status_code, 200)
