# MindOS documentation

- **[Architecture: Desktop Robot](architecture/14-desktop-robot.md)**: the target system.
  Covers the desktop app (Electron, Atomic Design), the Python modular-monolith backend (Clean
  Architecture, DDD, vertical slices), flows, data model, security, testing, delivery plan and
  decision records.
- **[Desktop system tools](architecture/15-desktop-system-tools.md)** (proposed): date/time
  and open-app voice tools, their permission model and delivery plan.
- **[Robot design](design/)**: the approved robot. `robot-human-preview.png` shows the voice states
  and walk; `robot-human-desktop.png` shows it at real size on a desktop. The other images are the
  earlier design.
- **[MindOs.Backend](../MindOs.Backend/README.md)**: running and developing the Python backend.
- **[MindOs.Desktop](../MindOs.Desktop/README.md)**: running and developing the desktop robot.

The documents for the earlier NestJS/Next.js platform and the .NET service, React client and old
voice worker were removed with that code. They remain in git history.
