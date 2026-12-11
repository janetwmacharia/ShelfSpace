
from datetime import date

from django.test import TestCase
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError

from inventory.models import (
    Vendor,
    Shelf,
    ShelfAllocation,
    Product,
    StockMovement,
)

from .models import Order, OrderItem, RiderAssignment, CourierDispatch
from .services import (
    submit_order,
    handover_order,
    receive_customer_pickup,
    collect_customer_pickup,
    register_courier_dispatch,
    assign_courier_rider,
    record_courier_receipt,
    confirm_courier_dispatch,
    accept_rider_assignment,
    start_delivery,
    complete_delivery,
)

User = get_user_model()

class OrderProcessingTests(TestCase):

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

        self.rider = User.objects.create_user(
            username="rider1",
            password="testpass123",
            role="RIDER"
        )

        self.vendor = Vendor.objects.create(
            user=self.vendor_user,
            business_name="Test Fashion Store",
            business_phone="0712345678"
        )

        self.shelf = Shelf.objects.create(
            shelf_code="SH-TEST-01"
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
            name="Ladies Dress",
            sku="ORDER-TEST-001",
            quantity=20,
            low_stock_threshold=5,
            selling_price=1500
        )

    def create_order(self):
        return submit_order(
            vendor=self.vendor,
            created_by=self.vendor_user,
            customer_name="Mary Wanjiku",
            customer_phone="0712345678",
            fulfillment_method=Order.FulfillmentMethod.LOCAL_DELIVERY,
            items=[
                {
                    "product_id": self.product.id,
                    "quantity": 2
                }
            ],
            delivery_address="Nairobi CBD"
        )

    def test_vendor_can_submit_order(self):
        order = self.create_order()

        self.assertIsNotNone(order.id)
        self.assertEqual(order.vendor, self.vendor)
        self.assertEqual(order.status, Order.Status.SUBMITTED)
        self.assertEqual(order.items.count(), 1)

    def test_submitting_order_does_not_reduce_stock(self):
        self.create_order()

        self.product.refresh_from_db()

        self.assertEqual(self.product.quantity, 20)

    def test_order_cannot_exceed_available_stock(self):
        with self.assertRaises(ValidationError):
            submit_order(
                vendor=self.vendor,
                created_by=self.vendor_user,
                customer_name="Mary Wanjiku",
                customer_phone="0712345678",
                fulfillment_method=Order.FulfillmentMethod.LOCAL_DELIVERY,
                items=[
                    {
                        "product_id": self.product.id,
                        "quantity": 50
                    }
                ],
                delivery_address="Nairobi CBD"
            )

        self.product.refresh_from_db()

        self.assertEqual(self.product.quantity, 20)
        self.assertEqual(Order.objects.count(), 0)

    def test_management_can_handover_order(self):
        order = self.create_order()

        order.status = Order.Status.READY
        order.save(update_fields=["status"])

        RiderAssignment.objects.create(
            order=order,
            rider=self.rider,
            assigned_by=self.admin
        )

        handover_order(
            order_id=order.id,
            processed_by=self.admin
        )

        order.refresh_from_db()

        self.assertEqual(
            order.status,
            Order.Status.OUT_FOR_DELIVERY
        )

    def test_handover_deducts_stock(self):
        order = self.create_order()

        order.status = Order.Status.READY
        order.save(update_fields=["status"])

        RiderAssignment.objects.create(
            order=order,
            rider=self.rider,
            assigned_by=self.admin
        )

        handover_order(order.id, self.admin)

        self.product.refresh_from_db()

        self.assertEqual(self.product.quantity, 18)

        self.assertEqual(
            StockMovement.objects.filter(
                product=self.product,
                movement_type=StockMovement.MovementType.DISPATCHED
            ).count(),
            1
        )

    def test_same_order_cannot_deduct_stock_twice(self):
        order = self.create_order()

        order.status = Order.Status.READY
        order.save(update_fields=["status"])

        RiderAssignment.objects.create(
            order=order,
            rider=self.rider,
            assigned_by=self.admin
        )

        handover_order(order.id, self.admin)

        with self.assertRaises(ValidationError):
            handover_order(order.id, self.admin)

        self.product.refresh_from_db()

        self.assertEqual(self.product.quantity, 18)

        self.assertEqual(
            StockMovement.objects.filter(
                product=self.product
            ).count(),
            1
        )

class CustomerPickupTests(OrderProcessingTests):

    def create_pickup_order(self):
        return submit_order(
            vendor=self.vendor,
            created_by=self.vendor_user,
            customer_name="Jane Wanjiku",
            customer_phone="0712345678",
            fulfillment_method=Order.FulfillmentMethod.CUSTOMER_PICKUP,
            items=[
                {
                    "product_id": self.product.id,
                    "quantity": 3
                }
            ]
        )

    def test_management_can_receive_customer_parcel(self):
        order = self.create_pickup_order()

        pickup = receive_customer_pickup(
            order_id=order.id,
            received_by=self.admin
        )

        order.refresh_from_db()

        self.assertEqual(
            pickup.status,
            "AWAITING_COLLECTION"
        )
        self.assertEqual(order.status, Order.Status.READY)

    def test_customer_collection_updates_order(self):
        order = self.create_pickup_order()

        pickup = receive_customer_pickup(
            order.id,
            self.admin
        )

        collect_customer_pickup(
            pickup.id,
            self.admin
        )

        pickup.refresh_from_db()
        order.refresh_from_db()
        self.product.refresh_from_db()

        self.assertEqual(pickup.status, "COLLECTED")
        self.assertEqual(order.status, Order.Status.COMPLETED)
        self.assertEqual(pickup.collected_by, self.admin)
        self.assertIsNotNone(pickup.collected_at)
        self.assertEqual(self.product.quantity, 17)

    def test_parcel_cannot_be_collected_twice(self):
        order = self.create_pickup_order()

        pickup = receive_customer_pickup(
            order.id,
            self.admin
        )

        collect_customer_pickup(
            pickup.id,
            self.admin
        )

        with self.assertRaises(ValidationError):
            collect_customer_pickup(
                pickup.id,
                self.admin
            )

        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 17)

    def test_pickup_cannot_be_received_twice(self):
        order = self.create_pickup_order()

        receive_customer_pickup(
            order.id,
            self.admin
        )

        with self.assertRaises(ValidationError):
            receive_customer_pickup(
                order.id,
                self.admin
            )

    def test_local_delivery_order_cannot_be_registered_as_pickup(self):
        order = self.create_order()

        with self.assertRaises(ValidationError):
            receive_customer_pickup(
                order.id,
                self.admin
            )

        self.product.refresh_from_db()
        self.assertEqual(self.product.quantity, 20)

class CourierDispatchTests(OrderProcessingTests):

    def create_courier_order(self):
        return submit_order(
            vendor=self.vendor,
            created_by=self.vendor_user,
            customer_name="Jane Customer",
            customer_phone="0712345678",
            fulfillment_method=Order.FulfillmentMethod.COURIER,
            destination_city="Mombasa",
            items=[
                {
                    "product_id": self.product.id,
                    "quantity": 3,
                }
            ],
        )

    def test_register_courier_dispatch(self):
        order = self.create_courier_order()

        dispatch = register_courier_dispatch(
            order.id, "G4S", "Mombasa", 350, self.admin
        )

        order.refresh_from_db()

        self.assertEqual(
            dispatch.status,
            CourierDispatch.Status.AWAITING_DISPATCH
        )
        self.assertEqual(order.status, Order.Status.PROCESSING)

    def test_assign_rider_and_record_receipt(self):
        order = self.create_courier_order()

        dispatch = register_courier_dispatch(
            order.id, "G4S", "Mombasa", 350, self.admin
        )

        dispatch = assign_courier_rider(dispatch.id, self.rider)

        self.assertEqual(
            dispatch.status,
            CourierDispatch.Status.ASSIGNED_TO_RIDER
        )

        dispatch = record_courier_receipt(
            dispatch.id, "G4S-12345", self.admin
        )

        order.refresh_from_db()

        self.assertEqual(
            dispatch.status,
            CourierDispatch.Status.AT_COURIER
        )
        self.assertEqual(order.status, Order.Status.READY)

    def test_confirm_courier_dispatch_deducts_stock(self):
        order = self.create_courier_order()

        dispatch = register_courier_dispatch(
            order.id, "G4S", "Mombasa", 350, self.admin
        )

        assign_courier_rider(dispatch.id, self.rider)

        record_courier_receipt(
            dispatch.id, "G4S-12345", self.admin
        )

        confirm_courier_dispatch(dispatch.id, self.admin)

        dispatch.refresh_from_db()
        order.refresh_from_db()
        self.product.refresh_from_db()

        self.assertEqual(
            dispatch.status,
            CourierDispatch.Status.DISPATCHED
        )
        self.assertEqual(order.status, Order.Status.DISPATCHED)
        self.assertEqual(self.product.quantity, 17)

    def test_cannot_confirm_courier_dispatch_twice(self):
        order = self.create_courier_order()

        dispatch = register_courier_dispatch(
            order.id, "G4S", "Mombasa", 350, self.admin
        )

        assign_courier_rider(dispatch.id, self.rider)

        record_courier_receipt(
            dispatch.id, "G4S-12345", self.admin
        )

        confirm_courier_dispatch(dispatch.id, self.admin)

        with self.assertRaises(ValidationError):
            confirm_courier_dispatch(dispatch.id, self.admin)

    def test_cannot_record_receipt_without_rider(self):
        order = self.create_courier_order()

        dispatch = register_courier_dispatch(
            order.id, "G4S", "Mombasa", 350, self.admin
        )

        with self.assertRaises(ValidationError):
            record_courier_receipt(
                dispatch.id, "G4S-12345", self.admin
            )
