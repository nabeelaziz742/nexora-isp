from decimal import Decimal

from django.db import migrations, models


def assign_account_numbers(apps, schema_editor):
    DealerEmployee = apps.get_model("customers", "DealerEmployee")
    counters = {}
    for employee in DealerEmployee.objects.select_related("dealer").order_by("dealer_id", "created_at"):
        seq = counters.get(employee.dealer_id, 0) + 1
        counters[employee.dealer_id] = seq
        employee.account_number = f"EMP-{employee.dealer.dealer_code}-{seq:03d}"
        employee.account_sequence = seq
        employee.save(update_fields=["account_number", "account_sequence"])


class Migration(migrations.Migration):

    dependencies = [
        ("customers", "0018_dealer_request_customer_id_employee"),
    ]

    operations = [
        migrations.AddField(
            model_name="dealeremployee",
            name="account_number",
            field=models.CharField(blank=True, default="", max_length=50),
        ),
        migrations.AddField(
            model_name="dealeremployee",
            name="account_sequence",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="dealeremployee",
            name="opening_balance",
            field=models.DecimalField(decimal_places=2, default=Decimal("0.00"), max_digits=12),
        ),
        migrations.AddField(
            model_name="dealeremployee",
            name="opening_balance_set_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(assign_account_numbers, migrations.RunPython.noop),
    ]
