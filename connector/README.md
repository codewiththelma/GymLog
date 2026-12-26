# GymLog connector for Claude

Lets Claude read and add to your GymLog, so you can text it your food and workouts. It runs on Cloudflare's free plan.

## Set it up
In a terminal in this `connector` folder:

1. `npx wrangler login` and sign in to Cloudflare in the browser.
2. `npx wrangler deploy`. Copy the address it prints, like `https://gymlog-connector.yourname.workers.dev`.
3. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` makes a random key. Copy it.
4. `npx wrangler secret put TOKEN_KEY`, then paste the key. **Never put it in a file, on GitHub or in a chat.**
5. In Claude on a computer: Connectors, Add custom connector, and paste the address with `/mcp` on the end. Log in with your GymLog email and password on the page that opens.

After changing any code in here, or `data/` or `nutrition.js`, run `npx wrangler deploy` again.

## Safety
- Your password goes from your browser straight to Firebase. This service and Claude never see it.
- Nothing is stored here. Claude holds an encrypted token that only this service can open.
- It uses your own login, so the database rules only let it reach your data.
- There's no way to delete anything through it.
- **To cut it off:** remove the connector in Claude. If you think someone else has access, change your GymLog password or run step 4 with a new key. Both end every connection.
