# Security

## Reporting a problem

Please report a security problem privately through GitHub: open the **Security** tab of this repo and choose **Report a vulnerability**. Do not open a public issue.

You will get an answer within 7 days. A fix is released as a patch version with a note in `CHANGELOG.md`.

## What counts

- A script that can delete or overwrite files it did not create.
- A check that can be passed by accident, such as the merge gate saying ready when a job failed.
- A way for repo content to make a skill run commands the user did not ask for.
- Anything that leaks a secret or personal data.

## Supported versions

Only the latest release gets fixes.
