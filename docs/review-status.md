# Reviews from outside, finding by finding

What people outside the project found when they read it, and what became of each finding. **None of these is an audit.** Each review is an issue that its author wrote and opened; their words are copied from it unchanged.

```bash
pnpm reviews:add --check   # reads each issue again and compares it with the record; needs a network, no account
pnpm judge                 # compares this page with the record, without a network
```

What each state means:

| State | What it says | Who gives it |
|---|---|---|
| open | True, or not answered yet, and not fixed | the project |
| fixed | A commit changed it, and a test shows it | the project |
| accepted | True, and it stays as it is, for the reason given | the project |
| not true today | It was true at the commit read, and is not now, for the reason given | the project |
| not true | It does not happen, for the reason given | the project |
| waiting for the contract release | It needs a change in the contracts, which the next release brings | the project |
| confirmed by the reviewer | The reviewer agrees with the answer | only a comment of theirs in the issue |

**When a finding counts as confirmed.** The author of the issue writes, in a comment of that issue, a line with the finding's id and the word "confirmed": `R1-2 confirmed`, or `Confirmed: R1-1, R1-2`. Beside them the line may hold only punctuation and the words "and", "is", "are", "fixed", "thanks" and "thank you": with any other word it counts for nothing, and somebody has to read it. Quoted lines, code and the comments of other people do not count. Neither does a comment from before the finding was last opened again, nor one on a finding still recorded as open or as waiting for the contract release. A finding that was never confirmed stays as the project left it.

How a review is recorded: [running.md](running.md#recording-a-review-from-outside). The rest of this page is written by `pnpm readme:figures` from [the record](evidence/reviews.json).

<!-- figure:reviews-status -->

No review from outside is recorded yet.

<!-- /figure -->
