import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("customers", "0017_dealer_sms_template"),
    ]

    operations = [
        migrations.AddField(
            model_name="inquiry",
            name="requested_customer_number",
            field=models.CharField(blank=True, default="", max_length=50),
            preserve_default=False,
        ),
        migrations.AddField(
            model_name="inquiry",
            name="requested_dealer_employee",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="requested_inquiries",
                to="customers.dealeremployee",
            ),
        ),
    ]
