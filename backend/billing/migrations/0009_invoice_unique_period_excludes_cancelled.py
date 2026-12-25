from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("billing", "0008_payment_collected_by"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="invoice",
            name="unique_service_billing_period",
        ),
        migrations.AddConstraint(
            model_name="invoice",
            constraint=models.UniqueConstraint(
                condition=~models.Q(status="CANCELLED"),
                fields=("organization", "service_account", "billing_period_start", "billing_period_end"),
                name="unique_service_billing_period",
            ),
        ),
    ]
