# LinkedIn Wrapped

## What is this?

A free skill for AI agents that turns your own LinkedIn analytics into a year-in-review: one summary card to share, a set of slides and a PDF carousel.

This guide covers **Claude Code** and **Codex**. Other agents need to run local commands, open Google Chrome and save files on your computer.

![Summary card for a fictional member](examples/summary.png)

## What you get

![Eight slides for a fictional member](examples/slides.png)

The examples use invented data.

| Source | Wait | What it shows |
| --- | --- | --- |
| **Your analytics** | None | Impressions, people reached, new followers and your biggest post |
| **Your LinkedIn archive** (optional) | About 24 hours | When you wrote, comments you wrote and people you connected with |
| **A scan of your posts** (optional) with [get-linkedin-recent-activity](https://github.com/boonkgim/get-linkedin-recent-activity) | A few minutes | Your posting calendar, longest streak, reposts and themes |

A script calculates every number. Your agent only helps with the words.

## How to install

Paste this into Claude Code or Codex. Your agent handles the setup and asks before touching LinkedIn.

```text
Install this skill and make my LinkedIn Wrapped.
https://github.com/boonkgim/linkedin-wrapped
```

## How it gets your numbers

Your agent checks what your computer can do and offers the simplest way.

| Your setup | What happens | What you do |
| --- | --- | --- |
| Your agent can already use your Chrome | It downloads your analytics for you | Say yes |
| Your agent can open its own Chrome window | It downloads your analytics and a few extra details | Sign in once, then close the window |
| Neither, or you’d rather do it yourself | It opens the right LinkedIn page | Click **Export**, then **Confirm** |

Only the second way includes your growth percentage and the split of reactions, comments and saves. Keep your password and verification codes out of the chat.

## Add more of your year

LinkedIn can take about 24 hours to prepare your full archive, so request it now and make your first card while you wait.

1. Ask your agent to open the archive page, or go to **Settings → Data privacy → Get a copy of your data**. Request the larger archive.
2. When LinkedIn emails you, download it to your Downloads folder.
3. Tell your agent: “My LinkedIn archive is ready. Update my Wrapped.”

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

Files stay on your computer, including a separate Chrome sign-in profile. Anything your agent reads may go to your AI provider. From the archive, the script opens only your posts, comments, reactions, connections and LinkedIn’s topic scores for you. It never opens your messages.

**Is it safe for my LinkedIn account?**

Your agent only opens your own pages and posts nothing. LinkedIn restricts automated access, so letting the agent download for you is your choice. Clicking Export yourself avoids automation altogether.

**Why are reposts missing?**

LinkedIn’s yearly repost total can be far too low, so the skill leaves it out. The post scan adds reposts up one post at a time instead.

**Can it show my LinkedIn credibility scores?**

Only from some archives. LinkedIn changed how it presents these scores in downloads on 3 December 2026, and the skill has only been tested with an earlier archive. If it can’t read yours, it leaves that slide out.

**What does it need?**

Google Chrome and Node.js 20 or later. Your agent can check both. Automatic downloads also need LinkedIn set to English. So far it has been tested on Linux only.

[Instructions for AI agents](SKILL.md)

An independent project, not affiliated with or endorsed by LinkedIn. LinkedIn is a trademark of LinkedIn Corporation. The slides use Bricolage Grotesque under the SIL Open Font License.
