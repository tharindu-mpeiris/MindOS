"""MindOS voice agent.

A LiveKit Agents worker that holds a natural spoken conversation and operates
the MindOS web app for the user by sending commands to their browser tab.

    main.py       worker entrypoint — joins a room when MindOs.Service dispatches it
    config.py     settings, read once from the environment / repo-root .env
    metadata.py   who the agent is talking to, from the dispatch token
    session.py    the audio pipeline: VAD, STT, LLM, TTS, turn-taking, barge-in
    persona.py    how MindOS talks — the system prompt and the greeting
    assistant.py  the agent and its tools
    browser.py    the RPC bridge to the user's browser tab
    protocol.py   the browser contract, and how screens are described to the model
"""
