from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("customers", "0019_dealer_employee_account"),
    ]

    operations = [
        migrations.AddField(
            model_name="customer",
            name="nearest_location",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="inquiry",
            name="nearest_location",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="inquiry",
            name="requested_billing_day",
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="inquiry",
            name="bill_from_this_month",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="billingprofile",
            name="first_bill_month",
            field=models.DateField(blank=True, null=True),
        ),
    ]
