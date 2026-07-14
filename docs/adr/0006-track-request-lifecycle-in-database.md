# Track Request lifecycle in the database

Agency will store explicit Request statuses in the database: Mentioned, Researching, Clarifying, Brief Confirmed, Drafting Quote, Internal Review, Needs Client Info, Approved Next Step, Sent to Client, and Closed. Eve workflows provide durable execution, but the database remains the queryable business state for resuming Slack conversations and reporting operational progress.
