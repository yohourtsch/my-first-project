# Contact Email Setup (SMTP)

To enable real email sending from the contact form, set these environment variables before starting the server:

```powershell
$env:SMTP_HOST="smtp.example.com"
$env:SMTP_PORT="587"
$env:SMTP_USER="your_smtp_account@example.com"
$env:SMTP_PASS="your_smtp_password"
$env:SMTP_SECURE="false"
$env:SMTP_FROM_NAME="Linglong Website Inquiry"
$env:SMTP_FROM_EMAIL="your_smtp_account@example.com"
$env:CONTACT_TARGET_EMAIL="yehongzhe618@gmail.com"
```

Then start:

```powershell
run-server.cmd
```

If SMTP is not configured, inquiries are still saved to SQLite table `inquiries`, but email will not be sent.
