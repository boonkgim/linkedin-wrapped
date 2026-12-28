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

Paste this into Claude Code or Codex. Your agent handles the setup and asks which route you prefer.

```text
Install this skill and make my LinkedIn Wrapped.
https://github.com/boonkgim/linkedin-wrapped
```

## Two ways to make it

| | Easy | Fast |
| --- | --- | --- |
| **Best for** | Most people | People comfortable with browser automation |
| **You do** | Download your analytics from LinkedIn | Sign in once in a separate Chrome window |
| **First card** | Today | Today, in about 15 seconds |
| **Leaves out** | Growth percentage and the split of reactions, comments and saves | Nothing from your analytics page |

**Easy**

1. Your agent opens the right LinkedIn page in your usual browser. Click **Export**, then **Confirm**.
2. Tell your agent: “I’ve downloaded it. Make my Wrapped.”

**Fast**

Tell your agent: “Use the fast way.” When Chrome opens, sign in yourself and close that window. Keep your password and verification codes out of the chat.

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

The easy route never automates LinkedIn. The fast route opens your own analytics, top post and profile in a visible Chrome window and posts nothing. LinkedIn restricts automated access, so choose it at your own discretion.

**Why are reposts missing?**

LinkedIn’s yearly repost total can be far too low, so the skill leaves it out. The post scan adds reposts up one post at a time instead.

**Can it show my LinkedIn credibility scores?**

Only from some archives. LinkedIn changed how it presents these scores in downloads on 3 December 2026, and the skill has only been tested with an earlier archive. If it can’t read yours, it leaves that slide out.

**What does it need?**

Google Chrome and Node.js 20 or later. Your agent can check both. The fast route also needs LinkedIn set to English.

[Instructions for AI agents](SKILL.md)

An independent project, not affiliated with or endorsed by LinkedIn. LinkedIn is a trademark of LinkedIn Corporation. The slides use Bricolage Grotesque under the SIL Open Font License.
