# LinkedIn Wrapped

## What is this?

A free skill for AI agents that turns your own LinkedIn analytics into a year-in-review: one summary card to share, a set of slides and a PDF carousel.

This guide covers **Claude Code** and **Codex**. Other agents need to run local commands, open Google Chrome and save files on your computer.

![Summary card for a fictional member](examples/summary.png)

## What you get

![Eight slides for a fictional member](examples/slides.png)

The examples use invented data.

| Source | Time | What it shows |
| --- | --- | --- |
| **Your analytics** | Under a minute | Impressions, people reached, new followers, who follows you and your biggest post |
| **A scan of your posts** | A few minutes, longer if you post a lot | Your posting calendar, longest streak, reposts and themes |

A script calculates every number. Your agent only helps with the words.

## How to install

Paste this into Claude Code or Codex. Your agent handles the setup, then opens LinkedIn in Chrome and does the rest. If you’d rather export the file yourself, add “I’ll do the two clicks myself.”

```text
Install this skill and make my LinkedIn Wrapped.
https://github.com/boonkgim/linkedin-wrapped
```

## How it gets your numbers

Your agent checks what your computer can do and picks the way. It won’t stop to ask.

| Your setup | What happens | What you do |
| --- | --- | --- |
| Your agent can already use your Chrome, such as through a browser extension | It downloads your analytics and reads your posts there | Nothing |
| Your agent can open its own Chrome window | The same, in a separate window | Sign in the first time, then close the window |
| It can’t, or you’d rather do it yourself | It opens the right LinkedIn page | Click **Export**, then **Confirm**. It picks up the file by itself |

The two-click way leaves out your growth percentages, posting calendar, reposts, top five posts by title and the split of reactions, comments and saves. Keep your password and verification codes out of the chat.

## Make it yours

| Your goal | Ask your agent |
| --- | --- |
| Change the title | Give me three other creator types that fit my numbers. |
| Post it | Draft a short caption for my carousel. |
| Show your themes | Add a slide with the themes I wrote about most. |

## Common questions

**Is it free?**

The skill is free under the [MIT licence](LICENSE). Your AI provider’s usual charges may apply.

**Where does my data go?**

Files stay on your computer, including a separate Chrome sign-in profile. Anything your agent reads may go to your AI provider.

**Is it safe for my LinkedIn account?**

Your agent only opens your own pages and posts nothing. LinkedIn restricts automated access, and automation carries some risk to your account. Clicking Export yourself avoids automation altogether.

**Why are reposts missing?**

LinkedIn’s yearly repost total can be far too low, so the skill leaves it out. The post scan adds them up one post at a time instead. If you used the two clicks, or the scan couldn’t get back to the start of the year, reposts and the posting calendar are left out.

**What does it need?**

Google Chrome and Node.js 20 or later. Everything else installs itself the first time. Automatic downloads also need LinkedIn set to English. So far it has been tested on Linux only.

[Instructions for AI agents](SKILL.md)

An independent project, not affiliated with or endorsed by LinkedIn. LinkedIn is a trademark of LinkedIn Corporation. The slides use Bricolage Grotesque under the SIL Open Font License.
