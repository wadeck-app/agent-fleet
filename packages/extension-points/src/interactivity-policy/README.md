# interactivity-policy

Extension point S9: decides what happens to a `user_intervention` step when no connected worker has a user interface.

- `v1.ts`: `InteractivityPolicyProvider.decide` taking an `InteractivityRequest` and returning wait, or fail with a required reason.
