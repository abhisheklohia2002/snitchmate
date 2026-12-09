# Order finance and tailor commission

Open **Admin → Finance**. Admins and finance operators can look up an order by its displayed order number or UUID and enter actual pickup, return, payment processing and other direct costs. Explicitly enter zero only if the cost was zero. Edits are revision checked and audited. Admins (not finance-only users) can set a different commission percentage for each tailor or clear the override to use the environment default.

The applicable rate is captured privately when a quote is issued. Changing a tailor rate does not change an issued or accepted quote, or a prepared payout. Quotes issued before the migration continue to follow the prior default-based policy; leave that default unchanged through migration and reconciliation.

Contribution = recorded capture − completed refunds − original quote tax − recorded tailor payable − actual recorded order costs. The calculation counts customer delivery charges only through the capture, and commission only through the reduced tailor payable. It does not measure bank settlement, tax credits or fixed overhead. The app withholds the calculation if the order is incomplete, captures do not reconcile, a refund is open, or cost/payout records are missing. Razorpay's stored records do not distinguish test and live mode, so verify against the provider independently.

Before enabling real money, reconcile captures, tax, refunds and externally executed payouts against actual provider/bank statements. Saving costs or changing commission never moves money. Migrate API before releasing the web UI. Run disposable-database integration checks with mock payment and OTP and real authorization rules.
