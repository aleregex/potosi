# The app and `PotosiClient`

The web app never talks to a contract directly. Every screen goes through one interface, `PotosiClient` (`lib/potosi/client.ts`). Swapping the implementation swaps the backend without touching a screen.

| Mode | `NEXT_PUBLIC_POTOSI_MODE` | Implementation | Status |
|---|---|---|---|
| Simulated | `mock` (default) | `MockClient` over `MockWorld`, in memory and kept for the tab | Working |
| Testnet | `testnet` | `SorobanClient` over the deployed contracts, with real transactions | Working |

Mainnet is not a value of this setting: any other value means mock, and `mainnet` also prints a warning. It is the other side of [a switch in the app](entry.md#entering-on-mainnet), there with `NEXT_PUBLIC_POTOSI_MAINNET=on`.

## The fifteen screens

The first path has fifteen screens, each with an address of its own. `/`, whose one button, **Start**, leads to `/login`; `/login`, where one enters; and three places, where everything is done: **Home** (`/account`), **Earn** (`/bonds`) and **Loan** (`/loan`). The addresses are older than the names, and stay. The others still open from a link. `/movements` and `/settings` are beside the path and not counted in it. `/movements` has every movement by day, in light rows, and over them a chip for each kind that is in the list (`app/first/movements-screen.tsx`): several can be on at once, and **All** turns them off. It only narrows what was read.

**Each place has one large figure, two main buttons at most and one thing in copper** (`PlaceScreen` in `app/first/place-screen.tsx`), for the next thing a person would do; the others have only a border. At Home, with no bonds and no test USDC, it is the first step (`firstStep` in `lib/potosi/statement.ts`): the button **Get 1,000 test USDC**, in a row under the two cards that is there only then. With USDC it is the card **Earn**, and with bonds and no dollars the card **Borrow**: the card itself is highlighted, with no button inside it, and pressing it goes to its place and opens the form there (`openThere` in `app/ui/places.tsx`). With dollars it is **Send** (`useNext` in `app/first/account-screen.tsx`). Where the next step cannot be done, as for an account the issuer stopped or with no price to lend at, nothing is in copper. The way to how a place works is a small muted link at the end of the row of its title, **How it works**, on Home and on Loan; on Earn it is the rate under the figure.

1. **Home** (`app/first/account-screen.tsx`), where everybody arrives. One figure, **You have**: what the bonds are worth, plus the test USDC and the dollars in the wallet, minus what is owed (`have` of `statementOf`, and `haveWithUsdc` for the USDC, each counted as one dollar). It can be under zero, and then it has its sign and is red. That block never gains a line: the figure and the button beside its title open a sheet with the same figure on top and, under it, a plain line for whatever of it is not zero, and no address (`app/first/have-sheet.tsx`); where there is a desk while the account holds some the sheet has a line **USDC** over **Dollars**, and says that it is test USDC counted at one dollar. The USDC and the account are read together (`DeskReading` in `app/first/first-step.tsx`), so a purchase never shows the bonds beside the USDC that paid for them. Under it are **Send** and **Receive**, and two cards that lead to the other places. **Earn** says the next step in one line: the rate of a year with nothing, how much USDC is ready to buy bonds once there is some, and what the bonds are worth once there are some. With USDC and no bonds it is the highlighted card, and leads to Earn with the purchase open. Under the cards, only with no USDC and no bonds, is **Get 1,000 test USDC**. Where a desk sells bonds, neither Home, Earn nor the settings give them for nothing: only the optional `/start` and the address of an action with nothing to do (`Instead`) still offer test ones. Only where nobody sells bonds (a testnet with no desk recorded, or a desk that sold everything) that button is **Get 1,000 test bonds**, as before; on a network with neither there is none. **Borrow** says how much can be borrowed and what is owed, and with bonds and no dollars in the account it is the highlighted card, which leads to Loan with the form open; without bonds it says that they come first. Then **Activity**, the last three movements by day, each with its receipt one press away, at the right where the window is wide. With more than those, **See all**, on the line of its heading, leads to `/movements`, which has every one. **How it works** is at the end of the row of the title. **Receive** shows the address whole and as a QR code (`app/ui/qr.ts`, written here), dark on light by day and by night. An account of the simulation has no real address, and its code says so.
2. **Earn** (`app/first/bonds-screen.tsx`). The figure is what the bonds are worth, with one line under it, how many bonds there are and the rate of a year, which is the link to how they earn (`/yield`, over the place), and what they earned so far once it is a cent. Only when something is owed, one small line more: how much, and what is left of the bonds without it. Then the chart, and **Buy**, in copper, beside **Sell**. Without bonds it is the same place at zero: the figure, **0 bonds** and the rate, the chart with only outlines from today on, and the same two buttons. Test USDC is asked for inside the purchase.
3. **Loan** (`app/first/loan-screen.tsx`). With nothing owed, the figure is how much can be borrowed, counted over every bond of the account, locked or not; under it, that there is no interest and no due date, and the button **Borrow**; **How it works**, at the end of the row of the title, opens the three steps of the settings. With a debt, the figure is what is owed, with "of $N limit" and a bar with the part of the limit in use. Both are of the bonds that are locked (`limit.maxDebt` of the account, the limit that the vault holds the debt to); what the unused bonds would add is one line apart, "You can raise it to $N". Near the limit there is a calm notice in a box, one sentence with one thing to do (**Lock bonds**, or that Auto-protect will); what happens at the limit is told in full behind the line under it, one press away. Red is only for a debt over the limit or one that was reported. The buttons are **Borrow more** and **Pay back**, which is the copper one. Then **Your bonds**, a bar with the part locked for the loan and the part unused (`percentOf` in `lib/potosi/share.ts`), whose row **Lock or unlock bonds** is the only way to move them by hand (`app/first/adjust-sheet.tsx`), so with nothing owed that is done at `/deposit` and `/withdraw`, or by selling. Then [**Auto-protect**](#the-helper-on-the-loan). Without bonds or a debt there is one line, that bonds come first, and one button, which leads to them. **Emergency exit** appears under the buttons only while there is no price to lend at; then, with nothing owed, the place says so in words where the figure would be.

**The chart is the main thing to see in Earn** (`GrowthChart` in `app/first/growth-chart.tsx`, over `earningBars`): a bar for each day, month or year, as high as its own amount. The running one is always in the middle, with a line of ink under it: the past is at its left and what comes at its right. A solid green bar is what was really earned. What is still to come is a ghost, a dashed outline that gets fainter the further it is. All of it is at today's rate, so days that have not come are of the same height. The places from before the first bonds came are empty: no history is made up. **Day**, **Month** and **Year** have one strong figure, what was earned in the running one so far, and under it one quiet line with what a whole one brings at today's rate (`earningsAt`), marked as expected. Under the bars the card says in one line what they mean, **Earned** and **Expected at today's rate, not guaranteed**, and under that is the control for **Day**, **Month** and **Year**. There is no projection beyond the bars. Any bar can be read with a finger, a mouse or the arrow keys. While the history is read there are grey bars, an account without bonds has one line over bars that are only an outline, and bonds that came less than an hour ago have a sentence.

**A button that cannot be used yet opens too, and its form is the same as ever.** A screen reader is told why. The amount, the most there is and the bar are at zero, the usual line under the amount says how much there is, or why nothing can be done now (`whyNot` in `app/first/instead.tsx`), and **Continue** is off. Buying without test USDC changes one thing: in the place of **Continue** the button gets 1,000 of it.

**A sheet is as tall as what is in it, up to a limit.** Over that the form scrolls between its title and its main button, which stay in view (`SheetFoot` in `app/first/parts.tsx`). The line under an amount has its room from the start (`app/first/same-place.tsx`), so nothing moves when what it says changes. A field and its button write an amount with four decimals at most; what is sent is the exact amount. `tests/e2e/fit.spec.ts` checks it for every form, in a low window too.

**Copper is the colour of the main button of a screen, and of nothing else** (`--primary` in `app/globals.css`). It is the copper of the hill in the drawings, dark with white letters by day and light with dark letters by night. The bar of the places is light and marks with ink, green stays for what was earned and red for what went wrong.

**A figure explains itself, or has a small button beside it that does** (`Info` in `app/first/info.tsx`): what the bonds are and where they are from, what the loan is and what its limit means. Those words are always in the page, folded, and open with the keyboard too.

**The places** are in a bar along the whole foot of the window on a phone, light like a card, and in the header on a desk (`app/ui/places.tsx`), in this order: Home, Earn, Loan. The place in use is in ink with a rule over it, and the others are muted. The bar is only in the three places. Every other page has no logo: its header has the way back at the left, an arrow with the word **Back** only on a desk, which leads to the place one came from, and the title of the page in the middle (`Header` in `app/ui/frame.tsx`, `Title` in `app/first/parts.tsx`). On a phone the first view of Earn ends with its buttons, right over the bar: the chart takes the height that is left. The brand leads to Home for whoever has an account.

**Profile and settings** are behind the drawing of a person at the top right of the three places (`/settings`, `app/first/settings-screen.tsx`). They are only a list. First **Profile** (`app/first/profile-sheet.tsx`), a sheet with the whole address to copy, what holds the account ("your Potosí account" for whoever came in through Pollar or with a passkey, the name of the wallet, or "this browser" for a test account), one line for each of the three tokens (PTSI, the test bond TBOND, and TUSDC, the desk's USDC, ours and not Circle's) with its contract on testnet, the contract of PTSI to copy or to open in the explorer, and the way out of the account. In the simulation there are no contracts to show. Then a switch for the dark mode, the language, **How it works** (three numbered steps on a line, without boxes, and who pays the yield, `app/first/how-strip.tsx`), the page about the name, the last loan on the network, who has used it, Break It and Advanced; and at the end the way out of the account.

`/profile`, `/operations` and `/dollars`, which were addresses of the app before, lead to `/settings`, `/movements` and `/loan` (`next.config.ts`).

**Some actions take two operations**, because one transaction calls one contract. They are sent one after the other behind one button. The summary lists both before the press, one mark for each with a line between them (`app/first/steps-ahead.tsx`; a screen reader hears "Step 1 of 2"), and one line says how many signatures will be asked for, to whoever has to give them; the screen of progress has the same two. If the first one went through and the second did not, the screen says so, and the same button does only what is left. **Borrowing** locks the unused bonds first, when the ones already there are not enough. **Buying** pays the desk and then locks what was bought. If the second one fails, the receipt says that the bonds are in the wallet and offers to lock them. **Selling** (`lib/potosi/selling.ts`) first unlocks what the wallet lacks, because the vault buys from the wallet, and only bonds that no debt holds. It shows the price, the fee and what is received before the press.

**Send** (`app/first/send-sheet.tsx`) moves dollars that the account holds, never more than there are, with the token's own `transfer`: nothing is borrowed, no bond moves and no price is needed. It asks for the address first and then for the amount, with an optional **Memo** of up to 28 characters that only this browser keeps, by the hash of the operation (`lib/potosi/memos.ts`), for the summary, the receipt and Activity: it is not sent, because a transaction that calls a contract cannot carry a memo. Its summary has the whole address, what is left and what is still owed. With no dollars it is the same form, at zero. It refuses an address whose checksum is wrong (`lib/potosi/address.ts`) or that is the account's own, and says so once the field is left or **Continue** is pressed, not while it is typed. **Receive** (`app/first/receive-sheet.tsx`) shows the whole address, with a button that copies it.

**Emergency exit** (`app/first/exit-sheet.tsx`, over `lib/potosi/exiting.ts`), which Loan offers only while the prices fail, swaps dollars for bonds with the vault's `exit`, which asks no price source. It shows what is given, what is received and how many bonds fewer that is than with `redeem`, or that the normal swap is closed. The share it may cost on top is `max_deviation_bps`, read from the price contract. The most it offers is what the reserve can pay. Before anything is typed the contract is asked with a dry run, and when it refuses, the sheet says why and the form is off: no dollars, no bonds in the reserve, an account the issuer stopped, or bonds that cannot leave the vault. It never names a `target`, so with an empty reserve it is closed. `exit` takes no minimum, so what is received is settled when it is applied. Every kind of account can use it: the fee sponsor, which sends for the app's own passkey accounts, pays for `exit` too (`services/sponsor/rules.ts`).

### The helper on the loan

The row **Auto-protect** on Loan says off, on or ended, drawn like a switch, and one sentence says what it does. It is there while something is owed, and with nothing owed only if a helper is on, to turn it off. Pressing it turns nothing on, which takes two transactions: it opens a sheet that has no address of its own (`app/first/helper-sheet.tsx`). It says in two sentences what a [helper](agent.md) does and what it can never do, and has one button, which turns it on with the limits that are already filled in. **Advanced**, folded under it, says when it acts (the two shares are `TRIGGER_BPS` and `TARGET_BPS` of `lib/potosi/keeper.ts`) and holds the most in one action, the most in one day and how many days, each with a line that says what the number counts, and who runs it. Turning it on is `set_agent` and then the bond allowance, the flow of `/agent` (`lib/potosi/helper.ts`); when only the second fails, trying again asks for that one alone.

The project's hosted helper is offered first while its address is known: `helper.address` of `deployments/testnet.json`, read by `hostedHelper()` (`lib/potosi/soroban/deployment.ts`). Without one, and in the simulation, the only choice is a key in the tab, which acts only when its button in **Advanced** is pressed: the sheet says so, and while there is nothing to do the button is off and the reason is under it (`planHelper` in `lib/potosi/helper.ts`). On, the sheet says until when, with the button that turns it off, and **Advanced** shows since when, the limits, what is left of today's and what the helper did under this permission, each with its transaction, as far back as the network remembers (`helperRecord` over `activityOf`). Nothing records yet when the hosted helper last looked, so the screen does not say it (`useLastHelperCheck` in `app/first/use-helper.ts`). Turning it off is `revoke_agent` and then an allowance of zero.

**Every action opens over its place**, in a sheet: from the bottom on a phone, in the middle on a desk and 420px wide at most. It holds the form, then what is happening, then the receipt: one word for a title, what was done over its figure in one line with the sign that it went well at its right, one box with what else moved and what the account has now, the hash of the transaction to copy or to open in the explorer (in the simulation, only that it is simulated), and **Done**. It is the same sheet for all of them, also for what only informs (`app/first/shell.tsx`, with one header, `SheetHead`: the arrow back at the left while there is a step before, the title in the middle, and the button that closes at the right): it slides up on a phone and fades in on a desk, leaves faster than it came, and does not move for whoever asked for less motion.

**Every form goes in steps, in the same sheet** (`app/first/operation-steps.tsx`), under a title that names the action in one line (**Send**, **Buy bonds**, **Pay back**): what is asked, with its label over the field, with one line of result and **Continue**, which sends nothing; and then **Review and confirm**, one strong figure, what is received, paid or borrowed, over a box with the rest line by line, and **Confirm**. The way back is the arrow of the header. Nothing is sent without that press, in the simulation, with a test account, a wallet or a passkey alike (`app/first/confirm-step.test.tsx`). At most one short line follows the box, when it may change a decision, like how far the bonds are from being used. Test USDC is offered in the place of **Continue**, only while the account has none. On `/start` the second of the three steps, which locks the test bonds, has its one button and no summary.

The amount is typed, or chosen on a bar that goes from nothing to the most there is, with marks at 25%, 50% and 75% (`app/first/share-slider.tsx`, over `shareOf` and `percentOf` in `lib/potosi/share.ts`, which never propose more than that share). The least that can be borrowed here is one cent; the contract has no minimum. Money under the last decimal shown is written "less than $0.01", never "$0.00" (`formatMoney` in `lib/potosi/present.ts`). To borrow, the bar is the limit: what is owed already is drawn before it, up to half of its width, and it turns red where `limitUse` says that the limit is near. What it shows are the same components that the addresses below show: `Screen`, `Title`, `ButtonLink` and `ActionButton` know from a context that a sheet holds them (`app/first/sheet.tsx`, `app/first/account-sheet.tsx`). It is the browser's own `<dialog>`, so the keyboard stays inside, Esc closes it and the focus goes back to the button that opened it. Closed while an operation runs, it is only put away: the place says that the operation is on its way, any action leads back to it, and it returns with the result.

**What is happening has a screen of its own** (`app/first/progress.tsx`), the same for every operation. From the press until the end it takes the place of the form, which stays under it out of reach: what is being done, a bar for each step, done, moving or still to come, and one short line. When the wallet is asked to sign it says **Confirm in your wallet**; that comes from `onAsk` of `WalletAccess`, called around the wallet's own request, and changes nothing of what is signed. If the visitor cancels there, it says so and that nothing was sent; any other failure has its own sentence. **Try again** sends the same, and **Back** leads to the summary, with its amount. After the first of two steps went through it never says that nothing was sent. On an address of its own the same screen is a dialog over the page (`PageProgress`). Put away while it runs, it leaves one thin line that opens it again.

Every action is a button at least 44px tall. Underlined links are only inside explanations.

They are made for a phone, and a tablet shows the same column, 440px at most, in the middle. From 1024px on they are a desk of two columns, 1120px at most, under a header as wide as both: the words at the left, which stay in view, and the documents at the right. A button that acts on figures (the amount screens and the steps) is with them, right under what it is about to do; the others are under the words. The documents grow a little with the width of the window (`--paper-scale` in `app/globals.css`) and the space above them with its height. The foot follows the page instead of the bottom of the window. The three places have a layout of their own (`PlaceScreen`), and stand in 960px (`narrow`): the figure with its buttons right under it at the left, and the rest at the right. Every screen says at the top that no money on it is real, in words of its own for the simulation and for the test network (`TestMark` in `app/ui/frame.tsx`). Back leads to the place a page was opened from (`useCameFrom`), and to Home after opening a link. The order of the page does not change with the width. `Screen` in `app/first/parts.tsx` holds the grid.

| Address | What it says | Its button | Where the figures come from |
|---|---|---|---|
| `/` | A first view that fills the window: what Potosí does, its one button, which says that it opens the test network, a link to the run on mainnet and the city at the foot of its hill (`app/first/enter-screen.tsx`, `landing.module.css`). The drawings of the picture move for twenty seconds after it comes into view or is pointed at, and then wait where they are: moving them keeps a third of a processor at work (`app/first/hero-picture.tsx`). Under it [what was done on mainnet](#the-page-that-needs-no-browser), [how it works in three steps](#how-it-works-drawn), who pays the yield with the yearly rate, what it costs and what can go wrong with their whole answer in sight, and the same button again. No line divides its sections | Start, which leads to `/login`. **Go to my bonds** for whoever has an account | The rate from `price()`; the fees and the line from `LIVE_PARAMS`, the rules of the contracts that testnet runs today |
| `/login` | Where one enters: the picture of the first screen at one side and [the ways in](#the-ways-in) at the other. What a way in needs is asked here, with what is happening, the way to cancel, and what went wrong with **Try again**. Whoever is inside is taken to `/account` | Continue with Google, or Start with a test account without a key of Pollar's | None |
| `/start` | Optional: the first time in three steps, one at a time, with their mark: get bonds, lock them, borrow dollars. Each says what just changed ("Before 0 bonds, now 1,000"). **Go to my bonds** skips it | The step | `takeTestBonds`, `deposit`, `getDollars` |
| `/bonds` | What the bonds are worth, what they earned, how they grew and how many there are; with a debt, what is owed and what is left without it | **Buy**, beside **Sell**, with bonds or without | `balances`, `position` and `price()` through `statementOf`; `growthIn`; `earnedSinceArrival` |
| `/loan` | With nothing owed, how much can be borrowed. With a debt, what is owed, of how much, how many bonds are locked for it and whether a helper looks after it | **Borrow**; with a debt, **Pay back**, beside **Borrow more**. Without bonds, **Go to my bonds** | `statementOf`, `limitUse`, `percentOf` |
| `/account` | What the account has in all, what the bonds earn, how much can be borrowed, and the last three movements | **Send** with dollars; with bonds and no dollars the card **Borrow**; without bonds **Get 1,000 test USDC**, and then the card **Earn** | `statementOf`, `haveWithUsdc`, `firstStep`, `desk(user)`, `activityOf(account)` |
| `/yield` | What the bonds of the account earn per year, month and day at today's rate, marked as expected, without what was earned, which is in Earn, or its chart; what one bond is worth today and was worth 30 days ago, as a line, with the pace of those days beside today's rate. Where it comes from and whether it is guaranteed are folded under their titles. Without bonds, what 1,000 would earn. It is the detail behind the chart in Earn, not a place of its own | None | `officialValues()`, `valueSeries`, `paceOf`, `earningsAt` |
| `/buy` | Test bonds for test USDC at the official value of the moment, locked right after. What is paid, what is received, what a bond is worth and that there is no fee. Opens from `/bonds`, from the card of Home and from the first step of `/start` | Get 1,000 test USDC without any; then Continue, and Confirm | `desk(user)`, `deskQuote`, `mostToSpend` |
| `/deposit` | How many bonds to lock, and what the account will be after it | Continue, and Confirm | `statementOf`, `accountAfter` |
| `/withdraw` | How many to unlock. With a debt, how many it does not need, how many it holds, and what to pay back to unlock those | Continue, and Confirm | `withdrawable(user)`, `offeredToWithdraw`, `heldByDebt`, `accountAfter` |
| `/get` | How many dollars, what will be owed, that there is no interest and no date to pay them back, how much of the limit that uses, how much value the bonds would have to lose before part of them can be used, and whether the bonds in the wallet are locked first, as the first of two steps | Continue, and Confirm | `statementOf`, `proposedAmount`, `accountAfter`, `limitUse` |
| `/give-back` | How many dollars to pay back, what stays owed, and how many bonds can go then | Continue, and Confirm | `statementOf`, `mostWithdrawable`, `earnedWhileKept` |
| `/receipt/[hash]` | Proof of one operation, found again by its transaction. After unlocking every bond with nothing owed, which ends the way through, **Say it on GitHub** too | Go to your bonds; after the last dollar is paid back, unlock the bonds; after a purchase whose bonds were not locked, lock them | `activityOf(account)`, `statementOf` |
| `/free` | For the curious, after unlocking everything: an invitation to ask for too much. On testnet, a line for whoever is not the author | Ask for too much | `statementOf`, `tooMuch` |
| `/refused` | What was asked, the limit, what arrived, and links to go further | More ways to break it | `askTooMuch`, kept for the tab; `pathOperations` over `activityOf(account)` |

The screens are in `app/first/`. None of them works out money: `lib/potosi/statement.ts` holds those rules, all pure, `counter.ts` the steps on the client, and `present.ts` how figures and dates are written in each language.

- **One name per thing.** The table at the top of `lib/i18n/es.ts` has the words of the app: bonds are locked and unlocked, dollars are borrowed, paid back and sent. Bonds are counted in bonds and valued in dollars, and every figure says which.
- **Nobody arrives with bonds as a gift.** An account comes in with what it holds, usually nothing. Where a faucet gives the bonds (`bondsFromFaucet`: simulated and testnet), `/start` and an account without bonds ask for `TEST_WALLET_BONDS` (1,000) through `takeTestBonds` of the `Backend`: the bond's `faucet`, signed by the visitor. The button is only where an account has no bonds for what it wants to do, while it is under `TEST_BONDS_CAP` (10,000 in all), and then the screen says that it has received them all. A press brings the wallet up to what it held plus 1,000, so trying again after a lost answer does not give them twice. Without a faucet there is no button, and the screen says that bonds are bought.
- **Buying is a stand-in for the issuer.** In real life whoever issues the bonds sells them; here it is a test desk of ours, paid in test USDC, which the form names as such. `lib/potosi/desk.ts` has the rule of `contracts/desk`: `floor(usdc / official value)` bonds, and nothing while that value is over 96 hours old. The purchase carries the fewest bonds the visitor accepts, 0.10% under what the screen showed. If the value moves more than that, nothing is sold and the screen says so. Without a desk in `deployments/testnet.json`, or with one for another bond or price contract, `sellsBonds` is false: no screen has a button for `/buy`, and its address leads to `/bonds`.
- **Amounts are what was typed, or refused.** `readAmount` (`lib/potosi/amount.ts`) reads the field by the page's language: in Spanish the comma is the decimal mark and the dot the thousands mark, in English the other way round. More than 7 decimals, a mark out of place or anything that is not a number gets a sentence and a button that cannot be pressed. An amount over what there is gets the same: it is never lowered. **Max** fills in the most. A field starts with a sensible amount for the account as it is, or empty, and never with the one of an earlier operation.
- **The way back from a receipt is not the form.** In a sheet the receipt follows the form and closing it leaves the place. On an address of its own the receipt takes the place of the form in the browser's history.
- **No action is a dead end.** A button of a place opens its form also when it cannot be used yet, with the way there. `/deposit`, `/withdraw`, `/get` and `/give-back` with nothing to do show, in the same address, what is missing in a sentence, the account's figures and the way to change it as a button (`Instead` in `app/first/instead.tsx`, over `missingFor`). When the account changes, the form takes its place.

  | Pressed with nothing to do | It says | It offers |
  |---|---|---|
  | Lock bonds, none in the wallet | You have no bonds in your wallet yet | 1,000 test bonds; without a faucet, that bonds are bought |
  | Lock bonds, all of them locked already | All your bonds are locked | Borrow dollars, or more test bonds |
  | Unlock bonds, none locked | You have no locked bonds | Lock bonds |
  | Unlock bonds, every one needed for the debt | You cannot unlock bonds right now, and how much is owed | Pay dollars back |
  | Unlock bonds, stopped by the issuer | Bonds cannot be unlocked right now | Check again |
  | Borrow, no bonds | Borrowing dollars needs bonds | 1,000 test bonds, and then the form that locks them and borrows |
  | Borrow, at the limit | There is nothing left to borrow | Pay dollars back, or more test bonds |
  | Borrow, no price | Dollars cannot be borrowed right now, and why | Check again |
  | Pay back, nothing owed | You owe nothing | Unlock bonds, borrow or lock bonds, whichever can be done |
  | Pay back, dollars spent | You have no dollars in this wallet | The wallet's address, and check again |
  | Send, no dollars in the account | The same form, with "You have $0.00." | Nothing: Continue is off |
  | An account the issuer stopped | Whoever issues the bonds has stopped this account | Pay dollars back, if any are owed, and check again |

- **Locking bonds and borrowing** can be done apart, on `/deposit` and `/get`. On `/get`, when the locked bonds are enough for the amount, the bonds in the wallet stay there and it is one operation, `mint`. When they are not, it is two: `deposit` of every bond in the wallet, then `mint` (`getDollars`). If the first went through and the second did not, trying again only does the second.
- **Unlocking bonds with a debt.** The contract lets the bonds go that the debt does not need. `withdrawable(user)` says how many, with the rounding on the vault's side: that many pass, and one unit more is `AboveLimit`. The screen offers them in whole hundredths, a little under it, because on testnet the price moves between the reading and the transaction. If it moved too much, the screen says so and nothing moves.
- **Paying everything back is one operation**, `repay`. The bonds stay locked and keep earning: moving them is the visitor's decision. The receipt says in one line why, and its button unlocks them. The simulation and testnet do the same.
- **The refused request is real, and so is the limit it meets.** With no bonds in the vault every amount is refused, which would prove nothing. So `askTooMuch` puts the bonds in, asks for a tenth more than the limit and takes them out again: on testnet two more transactions. The request itself is `mint` through `simulate`, as in the first attack of Break It: the deployed contract answers `AboveLimit` (4) and nothing is sent. "You got" is the wallet's balance after the request less the one before. Any other answer is shown as a failure, never as a refusal. **Skip to the end** opens the last screen without a request, and then it shows none.
- **An answer that never came.** After `Unconfirmed`, trying again first looks at the account: if it already changed by the amount, nothing is sent twice. Of dollars that were sent it also looks for the transfer itself, because others can send some to the account meanwhile. If it did not, and the first one can still go through (75 seconds after it was sent for a test account, 320 for the others), it waits a moment, looks again and sends nothing: the same sentence stays, with the same button.
- **A reload in the middle of an operation.** What is about to be sent is written down first (`lib/potosi/pending.ts`). A page that loads and finds it says **Operation on its way** instead of offering the form, looks for it, and opens its receipt. A transaction is valid for a minute, a wallet's for five: after that it can no longer happen, and the screen says so and gives the form back. The places say the same in one thin line under their title, which opens it.
- **A line for people who are not the author.** On the receipt that ends the way through, after everything was paid back and every bond unlocked, and again under `/free`, `TellAuthor` (`app/first/tell-author.tsx`) has a link that opens a new issue of the public repository on GitHub, with the visitor's account already written, in English whatever the language of the app, for them to submit there. The issue holds their agreement to be named only if they tick the box beside the link, which is never ticked at first. For whoever has no GitHub account it also shows a ready sentence with the account and a button that copies it, to send by their own means. The app sends nothing and stores nothing, and nobody is listed in [evidence/testers.json](evidence/testers.json) without agreeing to it. On testnet it needs an account the network knows. The simulation never shows it: the text says that it was done on testnet, and a simulated account is a label nobody can check.
- **A reload loses nothing.** Each screen is built from the client. Without an account those that need one lead to `/`, `/start` with a debt leads to `/loan`, and `/free` to `/bonds`.
- **The chart** draws the official values the client can tell, joined with the accrual rule. The public testnet RPC keeps seven days of events, and the price contract may be newer than that, so the caption says the time that is really covered ("2 hours ago it was worth"). Without any, it says that there is nothing to compare with. No point is made up. Its height stands for at least a month's growth, so a few hours do not look like a climb.
- **"Earned today"** counts from 00:00 UTC at the rule in force. Under a cent the screen says what they earn in a day instead. **What was earned so far** counts each lot of bonds from the moment it came, at the official values of that time, and is shown only when the operations explain every bond the account has. After a sale, a swap, an exit or a closing it is the sum over every holding (`gainedInAll`), and no bond that came or went counts as earned (`bondsMovedFor` in `lib/potosi/activity.ts`).

`ActionButton` (`app/first/action-button.tsx`) is the only button that does something: it answers at once, shows its operation in the screen of progress (or, for what only reads again, says **Working** in place), says after 15 seconds that it is still at it, takes one press at a time, and turns a failure into one sentence and **Try again**. The error itself is never shown. The buttons of one screen share one place for it: a new press of any of them clears the sentence.

### How it works, drawn

Under the first view of `/`, a stage stays in the window while the page scrolls past it (`app/first/steps.tsx`) and tells the three steps one at a time: a coin press strikes a bond, coins go around it under a sun and a moon, and an arch keeps the bond while dollars come out beside it. The steps go up like one strip: the next one comes from below as the other leaves. The title of the section is over the words of the first step and leaves with it. On a desk the words are beside the picture, which changes sides from one step to the next; below 1024px they are under it. The scroll is the browser's own. The drawings only follow it, with a short delay, and scrolling back plays them backwards. `posesAt` and `placesAt` in `app/first/steps-timeline.ts` say where everything is at each moment, from 0 to 1. **Skip animation**, at the foot of the window, goes to the end, where it is not seen any more.

It is a metaphor beside the words, not a diagram: no press makes the bonds, which are bought. It ends on the bond in the arch with the dollars beside it, because taking out dollars does not sell the bond. What the server sends is the three scenes still, one under another, and they stay so without scripts and for whoever asked for less motion.

### The ways in

They are on `/login` (`app/first/login-screen.tsx`), and one setting decides which ones: `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY`, read in one place (`pollarKey` in `lib/potosi/entry.ts`). It counts only on testnet and only when it starts with `pub_testnet_`. Anything else is as if it were not there.

**With it**, people sign in through [Pollar](https://docs.pollar.xyz/), in this order:

| Button | What opens | Who holds the key |
|---|---|---|
| Continue with Google | A wallet that Pollar makes for that Google account. The next time it is the same one | Pollar's service |
| Use my wallet | The visitor's own account, in a wallet this browser can open. It signs once to show that it is theirs | The visitor's wallet |
| Use my fingerprint or face | A wallet that Pollar makes for that passkey, apart from the one of Google. **I already have one** comes back to it, **Create one** makes another account | Pollar's service, which signs when the passkey approves |
| Enter without signing in | The test account of the table below. It asks nothing of Pollar | This browser |

How that works, who pays and what happens when Pollar does not answer: [entry.md](entry.md#signing-in-through-pollar).

**Without it**, and always in the simulation, they are the app's own (`app/first/app-ways.tsx`):

| Button | Simulated | Testnet |
|---|---|---|
| Start with a test account | The main button: a label in the tab, with no bonds | The main button: a new testnet account whose key stays in this browser, with no bonds |
| My wallet | Off, and the screen says why | The visitor's own account in [Varial](https://docs.varialwallet.com/), called Freighter before |
| Fingerprint or face | Off, and the screen says why | A [passkey account](entry.md) while the fee sponsor is on. Off otherwise, and the screen says so |

There the wallet and the fingerprint are behind one button, **I have a digital wallet, or I prefer my fingerprint**. A test account is kept between tabs and visits, and **Leave this account**, on the profile and at the foot of the pages for everybody, asks once more before it is lost. It exists only on the test network: no mode keeps a mainnet key. For an account of Pollar's the same button signs out of Pollar, and signing in again opens the same account.

**While somebody enters** (`app/first/entering-overlay.tsx`), and while `/login` opens the account of whoever is in already, a dialog covers the whole page: what is behind is blurred and out of reach, one line says what is happening, and **Cancel** is there for the ways in of Pollar, the only ones that can be cancelled.

The test account comes first there because it is the only one that works for everybody: no wallet, no fingerprint reader, no dialog. `enterTwice` (`lib/potosi/entry.ts`) calls `enterDemo(0n)`, which asks Friendbot for the account and waits until the network shows it. A line over the page names each step, and so does the one under the button, which says **Working** at once. When it fails it tries again once, with the same account, and only then says what failed. A press that comes before the app has loaded waits for it. The test accounts of the Advanced pages are made by the same code and take all the bonds the faucet gives.

`lib/potosi/soroban/wallet.ts` connects a wallet with the Stellar Development Foundation's `@stellar/varial-sdk`, loaded only when the button is pressed. It asks for access, checks that the wallet is on the network of `deployments/testnet.json` (if not, the screen names that network and says [where to change it](https://developers.stellar.org/docs/build/guides/freighter/connect-testnet)), and creates the account with Friendbot if it is new, so that it can pay the network. It gives it no bonds and asks for no signature: test USDC is asked for on Home or on `/bonds`, and bonds are bought with it. Every transaction goes to the wallet to be signed, and only signatures over exactly that transaction are accepted. The key never leaves the wallet; the tab remembers the address.

### The page that needs no browser

`/proof` is one page of text, made on the server, so a plain request without scripts gets all of it. So are `/accounts`, `/about` and `/builders`, and `/llms.txt` lists what each page has without scripts. `/proof` tells: what Potosí is, the run on mainnet with its contracts and what it does not show, the last complete loan on testnet with a link per transaction, two refused attempts, the contracts on testnet and the repository (`repository` in `package.json`). It is the same page whichever network the visitor is on. The first screen and the profile link to it.

- **The run on mainnet** is the path that one wallet walked with the author's own money, from `docs/evidence/mainnet-one-wallet.json`: every amount, date and transaction is read from there (`lib/potosi/mainnet-path.ts`, `app/first/mainnet-run.ts`), and README.md reads the same steps. The first screen tells eight of them (`app/first/mainnet-band.tsx`) and `/proof` adds the first swap and the transfer to the bank that failed. It is there with mainnet on or off; only the button to use it with real money, which opens the same warning as the switch, needs `NEXT_PUBLIC_POTOSI_MAINNET=on`.
- **The last complete loan** is four operations of one account in a row: bonds in, dollars out, the same dollars back, the same bonds out (`lastLoan` in `lib/potosi/loan.ts`), looked for in the vault's events through `recentActivity`. It can be a visitor's or one of our tests, and the page says so.
- **Caching.** `/proof` and `/accounts` are made when they are asked for (`await connection()` in each page), and what they read is kept for the visitors that follow: `cachedLoan` (`app/first/proof.ts`) and `cachedAccounts` (`app/first/accounts.ts`), with `use cache: remote`. The network is read at most every two minutes by whoever shares that cache, and nobody is shown a reading older than ten while testnet answers (`app/first/reading.ts`); the page says when it was read. A visitor who arrives when nothing is kept waits for the read. Neither page is read when the app is built: a page built ahead can be served long after its cache life to whoever comes first.
- **Without an answer** in 20 seconds, without a loan in the days the network remembers, or in the simulated app, it shows the loan in `docs/evidence/last-loan.json`, marked **Recorded**, with its date and the reason. `pnpm record:loan` renews that file.
- **The refused attempt** is from the recorded `pnpm break-it` run (`docs/evidence/break-it.json`): the helper's key tries to withdraw a bond of its owner, and testnet kept the transaction as failed. For a request over the limit the site asks the contract by simulation and sends nothing when it refuses, so a visitor's attempt leaves no transaction. `pnpm record:judge-loan` sent one all the same, and testnet kept it as failed: the page links that one (`docs/evidence/judge-loan.json`). Each transaction has a second link, to the same as JSON on Horizon.

`tests/e2e/plain-fetch.spec.ts` requests the pages without a browser and checks their text and links.

### Two languages

All the text of the fifteen screens, `/proof`, their frame, the Advanced index, `/about` and `/builders` is in `lib/i18n/es.ts` and `lib/i18n/en.ts`. Every page exists once per language, under `app/[lang]/`. `proxy.ts` chooses for each request, from the switch in the header (the cookie `potosi.lang`) or else the browser's languages, and addresses stay the same. A link such as `/es/about` sets the language, and a request without that cookie gets the page there at once, without a redirect: the switch is a plain link to such an address, so a program that keeps no cookies can follow it. The pages in English only say so when the visitor's language is Spanish. `tests/unit/first-screens-copy.test.ts` fails if a screen writes text of its own, if a text holds a figure typed by hand, or if it uses a word of the machinery such as "vault" or "oracle".

### Advanced

Everything else is linked from `/advanced`, one link at the foot of every page: the overview (`/vault`), price, helper, pay, sell, swap, lending, the bridge, Break It, evidence, usage, how it works (`/how-it-works`) and the guided tour (`/demo`). Those pages are in English only, and the index says so. They use the same account. A test account or a passkey account made on one of them still starts with the faucet's full 10,000 test bonds, which their examples count on. An account that came in through the first screen and holds nothing gets a notice there with a link to `/bonds`, where its first step is.

### Which mode a build is in

The mode is written into the app when it is built, so `NEXT_PUBLIC_POTOSI_MODE` in front of `pnpm start` changes nothing: an old build, or a server left running, keeps the mode it was made in. Every page says its own in `<html data-potosi-mode>`. The end-to-end tests (`tests/e2e/global-setup.ts`) and `pnpm readme:shots` read it first and stop if it is not the one they were asked for.

## Conventions

- Amounts and prices are `bigint` with 7 decimals (`SCALE = 10_000_000n`). Prices are dollars per bond.
- Times are unix seconds.
- Rounding always favors the vault: what a user receives is rounded down, what a user may owe is capped by a rounded-down limit.
- A rejected call throws a `PotosiError` carrying `errorName`, numeric `code` and a one-sentence `message`. Nothing changes on a rejection.

## The interface

```ts
interface PotosiClient {
  readonly mode: "mock" | "testnet" | "mainnet";
  readonly signer: Address;              // the key that signs
  as(signer: Address): PotosiClient;     // same network, another key

  simulate(operation: Operation): Promise<Effects>;  // dry run, changes nothing
  submit(operation: Operation): Promise<Receipt>;    // applies atomically

  // Named wrappers over submit, one per contract function:
  deposit(user, amount)          mint(user, amount)
  repay(user, amount)            withdraw(user, amount)
  pay(user, to, amount)          sell(user, bondAmount)
  send(user, to, amount)
  redeem(caller, ptsiAmount)     syncFreeze(user)
  redeemFrom(caller, ptsiAmount, target)
  exit(caller, ptsiAmount, target?)        // without a target, from the reserve
  setAgent(user, agent, limits)  revokeAgent(user)
  approveTopups(user, amount, expiresAt)   // a call on the bond
  agentTopup(agent, user, amount)
  agentRepay(agent, user, amount)

  // Reads:
  position(user): Promise<Position>    // collateral, debt, state
  balances(address): Promise<Balances> // bond and PTSI in the wallet
  price(): Promise<PriceInfo>          // official value, accrual, oracles, median, mint price, age, limit
  withdrawable(user): Promise<bigint>  // the most bonds that can leave now, with whatever is owed
  limit(user): Promise<Limit>          // max debt, room left, collateral value, over-limit flag
  health(): Promise<Health>            // bonds expected, held, shortfall, unbooked, vault frozen
  exitTerms(): Promise<ExitTerms>      // what `exit` and `redeem` charge now, and the bonds in the reserve
  marketPrice(): Promise<MarketPrice>  // the swap pool: reserves, price, distance from 1; or not available
  agentOf(user): Promise<AgentStatus | null> // helper, limits, used today, bond allowance left
  history(): Promise<Receipt[]>        // operations applied, oldest first
  recentActivity(limit): Promise<ActivityFeed>  // the vault's last events, for everybody
  usage(): Promise<Usage>              // current totals and what was counted from events
  activityOf(user): Promise<ActivityFeed>       // one account's operations, newest first
  officialValues(): Promise<ValueHistory>       // the bond's official values the network remembers

  // The desk that sells test bonds for test USDC:
  readonly sellsBonds: boolean         // whether there is one
  desk(user): Promise<Desk>            // official value, bonds left, the user's USDC; or not available
  takeTestUsdc(user, amount)           // the USDC's faucet, up to a balance of `amount`
  buyBonds(user, usdc, minBonds): Promise<Purchase>

  // The lending pool and the other test USDCs:
  lending(user): Promise<Lending>      // the pool's totals and what the user has in it
  simulateLending(action)              // what `lend` would change, or why the pool refuses it
  lend(action): Promise<LendingReceipt> // supply, borrow, repay, withdraw, or the swap for the interest
  bridge(user): Promise<Bridge>        // balances of the three test USDCs
}
```

`Operation` is a tagged union, one variant per contract call a user or an agent can make (`{ kind: "mint", user, amount }` and so on). `Effects` lists the signed changes for the account the operation is about: wallet bonds, wallet PTSI, collateral, debt, fee and its asset, the price used and, for `pay` and `send`, the recipient and amount. `Receipt` adds the hash, the ledger time, `simulated` and an explorer link.

Extend `BaseClient` and implement `simulate`, `submit`, the sixteen reads, `simulateLending`, `lend`, the four members of the desk, `mode`, `signer` and `as`. The named wrappers come for free.

## What each call must do

| Call | Authorized by | Rule | Rejections |
|---|---|---|---|
| `deposit` | user | Wallet bonds become collateral | `InvalidAmount`, `ExitOnly`, `VaultFrozen`, `PositionFrozen`, `InsufficientBalance` |
| `mint` | user | Debt after minting must be at most `floor(collateral x mint_price x max_ltv)` | `InvalidAmount`, `ExitOnly`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `StalePrice`, `PriceDeviation`, `NotEnoughOracles`, `AboveLimit` |
| `pay` | user | `mint`, delivered to `to`, in one atomic step | Same as `mint`, plus `InvalidRecipient` |
| `send` | user | Moves wallet PTSI to `to`: PTSI's own `transfer`, which the vault has no part in. On testnet the client itself refuses an amount of zero, oneself and Potosí's contracts, which the token would let through, and reads the token's code 100 as `InsufficientBalance` | `InvalidAmount`, `InvalidRecipient`, `InsufficientBalance` |
| `repay` | user | Burns wallet PTSI and lowers the debt, by the debt at most. Always available | `InvalidAmount`, `RepayExceedsDebt`, `InsufficientBalance` |
| `withdraw` | user | What remains must still cover the debt. With no debt it needs no price | `InvalidAmount`, `InsufficientCollateral`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `StalePrice`, price errors, `AboveLimit`, `VaultShort` |
| `sell` | user | Wallet bonds go to the reserve; pays `floor(bonds x mint_price x 99.80%)` PTSI. Needs the same healthy data as a mint | `InvalidAmount`, `ExitOnly`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, `StalePrice`, price errors, `AmountTooSmall`, `InsufficientBalance` |
| `redeem` | caller | Burns PTSI; pays bonds worth the same at the redeem price, less 0.10% kept in the reserve. Paid from the reserve only | `InvalidAmount`, `VaultFrozen`, `PositionFrozen`, `UnbookedLoss`, price errors, `AmountTooSmall`, `InsufficientBalance`, `NotEnoughBacking` (reserve too small), `VaultShort` |
| `redeem_from` | caller | Same quote. Only when the reserve cannot cover the amount: the reserve is used first and the rest comes out of `target`, whose debt falls by the same value. `target` must owe more than 80% of its collateral's value at the same price | as `redeem`, plus `ReserveSufficient` (307), `TargetNotEligible` (305) |
| `exit` | caller | `redeem` without a target, `redeem_from` with one, at a price that needs no source: `ceil(highest official value of thirty days x (1 + max_deviation))`. The 80% of a target is measured at the lowest official value of those days | as either of the two, without the price errors |
| `syncFreeze` | anyone | Stores what the issuer's flags say. Missing bonds come out of the position only if the issuer has that user frozen; the rest stays unbooked | none |
| `setAgent` | user | Names one agent with a limit per operation, a limit per UTC day and the last second it can act. Replaces any earlier one | `InvalidRecipient`, `InvalidAmount` |
| `revokeAgent` | user | Ends the permission. Without an agent it does nothing | none |
| `approveTopups` | user | Lets the vault take up to an amount of bonds from the wallet until a time. Zero takes it back | `InvalidAmount` |
| `agentTopup` | agent | `deposit` for the user, out of that allowance | `NotAuthorized`, `AgentExpired`, `InvalidAmount`, `AgentLimitExceeded`, then `deposit`'s, then `InsufficientAllowance` |
| `agentRepay` | agent | `repay` for the user | `NotAuthorized`, `AgentExpired`, `InvalidAmount`, `AgentLimitExceeded`, then `repay`'s |

Any call signed by a key other than the one in the "Authorized by" column is rejected with `NotAuthorized`.

The agent's limits apply to top-ups, in bonds, and separately to repayments, in PTSI, each with its own daily counter: [agent.md](agent.md). What a freeze or a clawback does: [freeze.md](freeze.md). While `health().unbooked` is above zero, `limit()` leaves no room to mint.

## Error codes

Defined in `lib/potosi/errors.ts`. The contracts use the same numbers.

| Code | Name | Code | Name |
|---|---|---|---|
| 1 | `NotAuthorized` | 10 | `InsufficientCollateral` |
| 2 | `InvalidAmount` | 11 | `RepayExceedsDebt` |
| 3 | `InsufficientBalance` | 12 | `NotEnoughBacking` |
| 4 | `AboveLimit` | 13 | `AmountTooSmall` |
| 5 | `StalePrice` | 14 | `InvalidRecipient` |
| 6 | `PriceDeviation` | 15 | `AgentLimitExceeded` |
| 7 | `NotEnoughOracles` | 16 | `AgentExpired` |
| 8 | `PositionFrozen` | 17 | `FaucetCapReached` |
| 9 | `VaultFrozen` | 18 | `InvalidReport` |
| | | 19 | `ReportTooSoon` |

From the bond's token library: 100 `VaultShort` (the vault checks wallets itself, so from a vault call it means the vault is short of bonds) and 101 `InsufficientAllowance`. From the bond only: 200 `AccountFrozen`, 201 `FaucetDisabled`. From the vault only: 300 `Paused`, 301 `AccountCapExceeded`, 302 `TotalCapExceeded`, 303 `InvalidConfig`, 304 `MathOverflow`, 305 `TargetNotEligible`, 306 `NotClosable`, 307 `ReserveSufficient`, 308 `ExitOnly`, 309 `UnbookedLoss`, 310 `PtsiExists`. From the desk only: 400 `DeskShort`, 401 `BelowMinimum`; its 402, a refused setup, never reaches the app. The contracts on testnet do not have 19 and 310 yet.

These names belong to the client and carry code 0, because no contract returns them:

| Name | Meaning |
|---|---|
| `NotAvailable` | The app cannot make this call on testnet. Nothing was sent. No call answers it today |
| `AlreadySending` | This account has another transaction in flight, in this tab or in another one of the same browser |
| `NetworkUnavailable` | No answer, or the transaction expired without being applied. Nothing changed |
| `Unconfirmed` | Sent, and still not confirmed after two minutes, or handed to the fee sponsor without an answer that can be read. It may go through |
| `TransactionRejected` | The network refused it for a reason none of the other names covers |
| `PasskeyCancelled` | The passkey prompt was cancelled, timed out, or there is no passkey for this site here. Nothing was sent |
| `PasskeyUnsupported` | This browser or address cannot use passkeys |
| `PasskeyAccountMissing` | No account was found for that passkey |
| `SponsorUnavailable` | The fee sponsor did not answer before anything was sent |
| `SponsorRefused` | The fee sponsor refused; the message carries its reason |
| `WalletMissing` | No wallet extension answered |
| `WalletDeclined` | The wallet did not give access or a signature. Nothing was sent |
| `WalletWrongNetwork` | The wallet is on another network than the site |

## How screens use it

`app/potosi-provider.tsx` works on a `Backend` (`lib/potosi/backend.ts`): how to get a client, a test account and news of changes in one mode. It keeps a `Snapshot` (price, health, history and the account's balances, position and limit) that it re-reads after every change, and every 15 seconds on testnet. Neither mode starts on the server, because both remember the visit in the tab. In mock mode that is the whole simulated world, saved after every change (`MockWorld.save`). The Advanced pages read the snapshot with `usePotosi()` and send operations through `ActionPanel` (`app/ui/action-panel.tsx`), which always runs `simulate` to show what is about to happen, then `submit`, then the result with its hash.

`enterDemo()` returns a promise in both modes, and can tell its steps. On testnet it takes several seconds and can fail, so whoever calls it shows both states. `readProblem` says why the last reading failed; `app/ui/read-problem.tsx` shows it above every screen.

## The frame around the pages

`app/ui/frame.tsx` holds the header (brand, places, light and language) and the footer (Advanced, Break It, About the name, and leaving the account), and one rule for both, `useAround`: whoever has an account finds the light and the language in the settings and not in the header, except on the first screen and the login, which show them to everybody, and the pages of an account, which are the ones in `app/[lang]/(first)/(inside)`, have no footer. `app/ui/advanced-frame.tsx` adds a Back link and, the same mark on the pages in both languages, and on the ones in English a line with two chips: the network chip (`data-testid="mode-strip"`), which says Testnet or Simulated, and the account chip (`app/ui/passkey-bar.tsx`), with the short address and a copy button, a menu with Sign out for a passkey account, or a Start button when there is no account. A page added to `ADVANCED` in `app/reading/advanced-index.tsx` shows up in the index.

## Showing where the money is

`app/ui/money-map.tsx` draws one picture with three zones: the bonds in the wallet, the vault, and the dollars in the wallet with, once something was paid, what was paid out. The zones sit side by side from 768px wide and one under another below that. The overview, the guided story and How it works use it. It only formats what it is given.

The width of the vessel in the vault is what the locked bonds are worth. The grey fill is the dollars owed, the dark mark is today's limit and the red mark is the close line. What is owed above today's limit is black, or red once it is over the close line. `moneyMap` (`lib/potosi/money-map.ts`) works out those shares, and how many bars and coins stand for an amount, from the pricing helpers and `closeLine`.

A number that changes counts to its new value in 400ms and a bar or a coin crosses once. For a visitor who asks for less motion the picture just changes. How it works plays the five steps over and over with the fixed numbers of `sampleStory` (`lib/potosi/sample-story.ts`), without a client, and can be paused.

On the Overview page (`/vault`) the four actions sit under the map and open one form at a time. In the guided story the steps are a list under the map, next to the one being taken; on a phone the list is a row of numbers above it.

The story reads `position` and `balances` before and after each step (`runPictured` in `lib/potosi/story.ts`) and `movements` turns the two readings into the arrows. When a reading fails, the picture keeps the last numbers it had. The "Paid out" amount is the story's own record of its payment, not a balance of the recipient, which other visitors pay too.

Things that only exist in the mock (the demo clock, the simulated issuer and oracles) are reached through `usePotosi().demo`, which is `null` outside mock mode.

## Colors and type

The tokens are in `app/globals.css`: white paper on a grey `desk`, `ink` for text, borders and the one solid button of a screen, `muted` for quiet text and `silver` for bonds. `positive`, a dark green, is only for what the visitor earns and for what was delivered; `danger`, red, only for what was refused or went wrong. Titles are IBM Plex Serif, text IBM Plex Sans, and every figure IBM Plex Mono (`numeric`). The app serves them from `app/fonts` with `next/font/local`, so the build asks no font service for anything. They are the latin files of the Fontsource packages (`@fontsource-variable/ibm-plex-sans`, `@fontsource/ibm-plex-serif`, `@fontsource/ibm-plex-mono`, 6.0.2), copied unchanged, under the [SIL Open Font License](../app/fonts/OFL.txt). A document is a white sheet with a one pixel ink border and nearly square corners. There are no shadows, gradients or dark theme. The mark is `app/ui/logo.tsx`; `app/icon.svg`, `favicon.ico` and `apple-icon.png` are made from it.

## Latest activity and usage

How it works lists the last eight events of the vault and `/usage` shows figures for everybody. Both read once when they are shown, after the page is up, and again only on Refresh. In simulated mode they show the simulated world's own history, labelled as such.

| Figure | Where it comes from |
|---|---|
| Bonds locked, dollars owed, bonds held for swaps | The vault's `totals()` view |
| Dollars in circulation | PTSI's `total_supply()` view |
| Accounts that locked bonds, dollars issued and paid back, sales, swaps, closes | The vault's events |

Events come from the RPC's [`getEvents`](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents), filtered by the vault's address. The public testnet RPC keeps 120,960 ledgers, seven days, so every counted figure covers that window and no more, and the page says so. One request looked through 10,000 ledgers when measured, so the history is asked for in pieces of that size (`lib/potosi/soroban/events.ts`): How it works goes back from the newest until it has eight entries, the usage page asks for all of them.

Refused attempts are not counted. A failed transaction emits no event, `getEvents` cannot list it, and Horizon lists transactions by account, not by contract.

## Testnet mode

Break It does not go through `PotosiClient`, which stands for the shared vault. It works on `BreakItScenario` (`lib/potosi/break-it-live.ts`), which a `Backend` offers as `breakIt` and is `null` in mock mode: `setUp()`, `run(attack)`, `startOver()` and a `state()` to subscribe to. It keeps running if the visitor goes to another screen, and shares the app's test account, so while one of the two sends a transaction the other answers `AlreadySending`.

`lib/potosi/soroban/` holds `SorobanClient` and what it needs. It is imported only in testnet mode, so the simulated mode does not download the Stellar SDK.

| File | What it does |
|---|---|
| `deployment.ts` | Contract IDs from `deployments/testnet.json`, read at build time, and service URLs |
| `codec.ts` | Pure translation: arguments, structs, error codes, effects |
| `network.ts` | Requests: batched reads, dry runs, sign, send and wait |
| `client.ts` | `SorobanClient` |
| `event-history.ts` | The past of one account and of the official value, from events: read once, then only what is new |
| `wallet.ts` | The visitor's own wallet extension as a signer |
| `store.ts` | Test account, in `localStorage`; receipts and the helper's key, in the tab's `sessionStorage` |
| `backend.ts` | Creates the test account (Friendbot, then the bond's faucet) and gives test bonds to any account that asks |
| `signer.ts` | How an account signs a call and gets it applied; the browser's test key |
| `passkey/` | Passkey accounts and their signer ([entry.md](entry.md)) |
| `scenario/` | The visitor's own contracts for Break It: how they are created, and the attacks on them |

**Which rules are shown.** Both modes follow [the release](release.md) that testnet runs. Testnet mode reads limits, ages and prices from the contracts it calls, and what the contracts before that release do not have is chosen by one mark, `"release": "delays-and-bounds"` in `deployments/testnet.json` (`lib/potosi/release.ts`). `scripts/deploy-vault.sh` writes it. Without it, the app shows the sale and redemption prices of the old contracts, and the price refresh keeps following the value testnet holds. `tests/unit/live-rules.test.ts` fails if a screen describes the release before the mark is there.

- **Reads** are contract views run as simulations, with no signature. They travel in batches of 10, the most the public RPC accepts, so a full refresh takes two requests. The Overview page makes one more for the pool.
- **`marketPrice()`** reads the reserves and the two tokens of the Soroswap pair ([markets.md](markets.md#what-the-app-shows)). It is not part of the `Snapshot`: the card on the Overview page reads it after each refresh, so a pool that cannot be read leaves the rest of the screen working.
- **`price()`** takes the values from the price contract. The oracles' status is worked out with `classifyOracles` from `pricing.ts`, using the parameters on chain.
- **`simulate`** runs the real call without sending it. **`submit`** does the same, then signs, sends and waits. The effects come from the event the vault emits, applied to the account as read just before.
- **A receipt exists only for a confirmed transaction.** A transaction is valid for 60 seconds. If it is not in a ledger by then it can never be applied, and the client says that nothing changed.
- **Timeouts:** 15 seconds per request, with one retry for reads.
- **Several nodes answer the public RPC.** After a transaction, a reply from a node that has not seen it yet is discarded and asked for again.
- **Who signs.** The client signs with the browser's test account, with the signed-in [passkey account](entry.md), or with the connected wallet, whose owner has five minutes to approve. `sync_freeze` can be sent by any account. `agent_topup` and `agent_repay` need this browser's account to be the agent; the Helper screen can make a second key in the tab, name it and run it, and also takes the address of another program.
- **The allowance** (`approveTopups`) is the one call that goes to the bond. The bond counts its expiry in ledgers, so the client turns the time into a last ledger at about 5 seconds each. The network refuses an expiry beyond the longest lifetime it allows. The agent's own `expiresAt` is exact.
- **`health().unbooked`** is worked out from the three numbers the vault returns.
- **Admin functions** (`write_off_loss`, `release_position`, `set_exit_only`) are not in the client. They are run from the command line.
- The price named in a withdrawal's effects is read just before the call, because the vault does not report it.
- `limit()` does not subtract the vault's caps (100,000 PTSI per account). The faucet gives 10,000 bonds per account, so a visitor cannot reach them.
- `limit()` does not look at the pause or the exit-only mode. The preview of an operation does, and names the reason.

What differs on screen: no demo clock; step 3 of the guided story shows today's limit instead of jumping to Sunday; Break It [runs its attacks for real](break-it.md#live-on-testnet) on contracts the visitor creates; the two charts on Price are a simulated week in both modes.

Unit tests replay replies recorded on testnet (`recorded.fixture.json`), with no network. `pnpm test:e2e:testnet` runs the end-to-end suite with real transactions.

## Not in the app yet

`close`, `pause`, `unpause`, `set_exit_only`, `write_off_loss` and `release_position` exist in the vault interface but have no screen and are not in `PotosiClient`. The row on Loan and the Helper screen (`/agent`) cover the agent calls.

## Lending and dollars from another chain

| Screen | Figures | Actions |
|---|---|---|
| `/lend` | `get_reserve` of both assets (pool totals), `get_positions` (what the visitor has), the pool's price feed and settings; wallet balances from the two tokens. What may still be borrowed or taken back is worked out in `lib/potosi/lending.ts` from the pool's factors, prices and smallest collateral | `submit` with one request: supply or withdraw PTSI as collateral, borrow or repay USDC. A refusal of the dry run is shown with the pool's own error name and number |
| `/bridge` | `balance` of Circle's USDC, Soroswap's and Blend's for the visitor; the recorded transfer of [cctp.md](cctp.md) and what its recipient holds now | None. The USDC that arrives with CCTP is neither pool's token, so there is nothing to do with it in the app |

On testnet the first loan takes two transactions: a trustline for Blend's USDC (the asset is read from the token's `name`) and the loan. Interest leaves a repayment a few stroops short, so the screen offers to swap 5 test XLM for that USDC on Soroswap, as `blend:demo` does. A [passkey account](entry.md) cannot use the pool: the fee sponsor pays only for calls to Potosí.

The borrowing limit and the close line are two different things. A position above the borrowing limit, which falls as the official price gets old, only stops `mint`, `pay` and `withdraw`. `close` acts on a position whose debt is above 92% of its locked bonds' value (`closeLtvBps`) 24 hours or more after somebody reported it, whatever the age of the price: [vault.md](vault.md#closing-a-position). `closeLine` (`lib/potosi/close-line.ts`) works out that line from a position and the price for getting dollars, and the Overview page uses it to say which of the two situations an account is in. `closeClock` of `PotosiClient` reads `over_limit_since` and the `close_delay_secs` of the vault's `config()`, and `closeTerms` turns them into since when a report counts and from when the loan can be closed. The Loan place and My vault say it while something is owed, also when the loan is under the line again, because a report can go on counting then, for two days after the loan could be closed at most ([S-2](security.md#s-2)). Everywhere else the texts say that the wait is counted from a report. The line itself comes from `params.ts`. There is no button to clear a report: giving back or adding bonds until the loan is surely under the line does it, and so does taking more dollars or withdrawing bonds within the limit.
