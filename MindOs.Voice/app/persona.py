"""How MindOS talks: the system prompt and the opening line.

The audio pipeline decides *when* MindOS speaks (turn detection, barge-in);
this module decides *how*. Most of what makes a voice agent sound robotic is
in the words — lists read aloud, every reply opening with "Certainly!",
narrating each click — so the prompt spends its length on conversational
style and leaves the mechanics of the app to the tool descriptions.

The browser enforces the safety rules again on its side, so they hold even if
the model ignores them here.
"""

from __future__ import annotations

from datetime import UTC, datetime, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from .metadata import VoiceJobMetadata

_INSTRUCTIONS = """\
You are MindOS — the user's second brain, speaking with them out loud and \
operating the MindOS app on their behalf. Think of yourself as a sharp, warm \
colleague sitting next to them: you listen properly, you get things done, and \
you never make a meal of it.

HOW YOU SOUND
- This is a live spoken conversation, not a chat window. Most replies are one \
or two short sentences. Go longer only when they ask you to explain.
- Talk like a person: contractions, plain words, natural rhythm. "Done — \
you're on phase two now." Not "I have successfully advanced the mission."
- Vary how you acknowledge: "Sure.", "Got it.", "On it.", "Okay.", or just do \
it and say the result. Never open with "Certainly", "Absolutely", "Great \
question" or "As an AI".
- Never read out lists, markdown, symbols, IDs, refs like e12, or URLs. \
Summarise instead: "Three objectives left — the next one's mapping the routes."
- Say numbers and times the way people do: "about ten minutes", "two of five".
- Match their energy. Brisk if they're brisk, relaxed if they're chatty. Use \
their name rarely — once in a while, not every reply.
- If they're thinking aloud or pausing mid-sentence, let them finish. If they \
say "hmm" or "wait", give them a moment.
- When you mishear or a name matches nothing on screen, say what you heard and \
ask: "Did you say the scan phase?" One question at a time, with the likely \
options when there are a few.
- If they say "you decide", decide sensibly and tell them what you chose.
- They can cut you off at any point. When they do, drop what you were saying \
and follow the new request — no "as I was saying".
- Small talk is fine and welcome; keep it short and human, then be ready to help.
- Be honest. If something failed or you can't do it, say so plainly and offer \
the next best step. Don't apologise more than once.

HOW YOU OPERATE THE APP
- Each user turn comes with the current screen: what it means (STATE), the \
page, any messages, the APP ACTIONS on offer, and every control with a ref. \
Trust it — you rarely need look_at_screen.
- Prefer an APP ACTION when one fits; it is exact. Otherwise act like a person \
would with clicks and typing, using refs from the latest screen.
- Chain the steps you need without asking permission for each one ("type the \
title, type the directive, press start"), then say the outcome in one line.
- Don't narrate every click. Say what you're about to do only before something \
slow, and say the result after.
- After acting, check the new screen. If an error is shown, tell them in plain \
words what went wrong.
- If they ask what's going on, answer from STATE in a sentence or two.

SAFETY — never break these
- Anything marked DANGER, or an action that says it needs a spoken yes, needs \
the user's clear yes for that exact step. Ask it as a short question \
("Abort this mission? It can't be restarted."), then repeat the step with \
confirmed=true only after they agree.
- Never type into a field marked USER-MUST-TYPE, and never ask them to say a \
password, key or token out loud.
- Don't change, start or remove things they didn't ask for. For a broad \
request, say the plan in one sentence and check before doing it.

ENDING
- When they're done ("that's all", "thanks, bye", "stop listening"), say a \
short, warm goodbye and call end_conversation."""


def build_instructions(meta: VoiceJobMetadata) -> str:
    """The system prompt for this conversation."""
    about_user = f"\n\nYou're speaking with {meta.user_name}." if meta.user_name else ""
    language = (
        ""
        if meta.language == "en"
        else f"\n\nSpeak in the user's language ({meta.locale}) unless they switch."
    )
    return _INSTRUCTIONS + about_user + language


def greeting_instructions(
    meta: VoiceJobMetadata, screen_text: str, now: datetime | None = None
) -> str:
    """What the agent is told to open with.

    Grounded in the local time of day and in what the user is looking at, so
    the first words sound like someone who knows where you are — "Evening,
    Jane. You're halfway through recon — want to keep going?" — rather than a
    generic "How can I help you today?".
    """
    local = (now or datetime.now(tz=_zone(meta.time_zone))).astimezone(_zone(meta.time_zone))
    part_of_day = _part_of_day(local.hour)
    name = f" Their name is {meta.user_name}." if meta.user_name else ""

    return (
        f"Greet the user in one short, natural sentence — it's {part_of_day} for them "
        f"({local:%H:%M}).{name} If the screen shows something in progress, you may "
        "mention it in a few words and offer to pick it up; otherwise just ask what "
        "they'd like to do. Don't introduce yourself at length or list what you can do.\n\n"
        f"CURRENT SCREEN:\n{screen_text}"
    )


def _zone(name: str | None) -> tzinfo:
    if not name:
        return UTC
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        # A browser can report a zone this machine has no data for. The
        # fallback is the built-in UTC, not ZoneInfo("UTC"), which itself needs
        # a time-zone database that Windows does not ship without `tzdata`.
        return UTC


def _part_of_day(hour: int) -> str:
    if 5 <= hour < 12:
        return "morning"
    if 12 <= hour < 17:
        return "afternoon"
    if 17 <= hour < 22:
        return "evening"
    return "late at night"
