from django.urls import path

from .views import (
    FinanceSummaryAPIView,
    ExpenseListCreateAPIView,
    MpesaCallbackAPIView,
    MpesaSTKPushAPIView,
)

urlpatterns = [
    path("summary/", FinanceSummaryAPIView.as_view(), name="finance-summary"),
    path("expenses/", ExpenseListCreateAPIView.as_view(), name="finance-expenses"),
    path("mpesa/callback/", MpesaCallbackAPIView.as_view(), name="mpesa-callback"),
    path("mpesa/stk-push/", MpesaSTKPushAPIView.as_view(), name="mpesa-stk-push"),
]