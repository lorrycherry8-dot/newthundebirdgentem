# SimpliAxis Email Template — Change Admin & Sales Passwords

This is the complete Git-ready Netlify website, upgraded from the previous version.

## What is new

Open your website → **🔐 Admin** → enter your current Admin password → scroll to **🔐 Password Management**.

- **Change Admin Password** — enter the current Admin password, new password, and confirmation.
- **Change Sales Password** — enter the current Sales password, new password, and confirmation. You must first enter the Admin panel using the Admin password.
- New passwords must be **8–128 characters**, containing at least one letter and one number, and must be different from the old password **and from the other role's password**.
- Changes are applied **immediately**, across all users, without redeploying or modifying GitHub.

## How passwords are stored

The existing initial passwords remain unchanged. Their initial salted **scrypt** hashes stay in the private server-side function `netlify/functions/auth.mjs`, not the publicly accessible HTML.

The **first time a password changes**, its new salted scrypt hash is written to a persistent Netlify Blobs site store, `simpliaxis-auth-v1`. Its saved hash overrides the original hardcoded hash. Plaintext passwords are never saved to the database or logged.

The `admin` and `sales` credentials are independent. Only an authenticated Admin can enter password management. Changing the Sales password additionally requires knowing the current Sales password.

**Important:** Do not delete the `simpliaxis-auth-v1` Blobs store. If deleted, the original code-based password hashes will become active again. Keep a copy of your new passwords in a password manager.

## Deploy on your existing Netlify site

1. Extract the ZIP and replace your GitHub repository files with the project contents. **Upload all folders**, not only `index.html`.
2. Keep the same existing Netlify site (`templateemail1`) to retain the existing LIVE salesperson data.
3. Netlify: build command blank; publish directory `public`; Functions directory `netlify/functions` (defined in `netlify.toml`).
4. Push/commit changes. Netlify redeploys automatically via Git (or trigger a deploy).
5. Open `https://templateemail1.netlify.app` → **🔐 Admin** → **Password Management** → change password.

No `SALES_ADMIN_PASSWORD` / `ADMIN_PASSWORD` environment variables are required by this code-only bootstrap version.

## Existing features preserved

- LIVE shared Sales Persons list: admin-add/remove appears for other visitors ~15 seconds later.
- Admin, Manage Courses, Combo Courses, course abbreviations, email template generator, and template copying.
- Admin visitor IP logs and copy counters stay local to each browser.

## Security notes

- Two separate passwords; login verification and editing run on backend Netlify Functions.
- Passwords are never committed as plaintext in the website or function source code.
- For additional protection on a public-facing website, consider managed authentication with MFA and brute-force/rate-limit protection.
- Keep the backup and Git repository private where possible, and never share either password publicly.
- No changes to passwords are possible by opening the HTML file locally; Netlify backend must be deployed.

## Multiple regions for the same salesperson (new)

In **Manage Sales Persons**, you can add `Ajay` three times, choosing **India/APAC**, **MEA/Europe**, and **USA** separately. The Select Sales Person dropdown displays `Ajay (India/APAC)`, `Ajay (MEA/Europe)`, and `Ajay (USA)`. The selected region controls the email signature. Each assignment has a distinct ID; deleting one does not delete the others. Adding the same name twice in the same region is blocked. Changes are shared with visitors via Netlify Blobs and updated every 15 seconds. All other functions, including the 8-character password minimum and website password-changing controls, are retained.

## Open in Thunderbird (local helper)

On your Windows PC (needs Python): keep `tb_helper.py` and `start_tb_helper.bat` in one folder and double-click `start_tb_helper.bat`. Keep the window open.
On the website, fill the form, enter the customer email and click **Open in Thunderbird**. A compose window opens with From hello@simpliaxis.com, To = customer, CC = sales person (name@simpliaxis.com), Subject = course, body = template.
Chrome may ask to connect to devices on your local network: click Allow.
