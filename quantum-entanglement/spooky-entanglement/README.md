# Spooky Entanglement

Two browser games built on one exact quantum-mechanics core (`src/quantum.ts`).

## Bell Run (`/`)

Bell Run is a game about quantum measurement and entanglement. You control a qubit marble and roll toward the Bell Core.

The game calculates its probabilities from quantum mechanics. Measurement gates use the Born rule, and entanglement stations create a correlated ghost twin.

## Spooky Sandbox (`/game`)

Spooky Sandbox is a procedurally generated island where entanglement is the resource. Harvest |Φ+⟩ pairs from Bell crystals, carry your half across the wilderness while travel decoheres it (Werner noise: η decays with distance), and crack correlation vaults with Born-rule joint measurements. Get CHSH-certified at the Bell monument, teleport home by spending one ebit, and grow your own repeater crystals.

Every island comes from a seed. Add `?seed=1234` to the URL to replay a world.

### Sandbox controls

| Input | Action |
| --- | --- |
| `W`, `A`, `S`, `D` | Roll the marble |
| `Space` | Jump |
| `Q`, `E` | Change the measurement basis |
| `F` | Interact: entangle / measure / CHSH |
| `T` | Teleport to the origin crystal (costs the pair) |
| `B` | Grow a repeater crystal (3 shards) |
| Mouse drag, wheel | Orbit and zoom the camera |

## Requirements

Install [Bun](https://bun.com/) before you run the project.

## Install

```bash
bun install
```

## Start the development server

```bash
bun run dev
```

Open `http://localhost:3000` in a browser.

## Controls

| Input | Action |
| --- | --- |
| `W`, `A`, `S`, `D` | Roll the marble |
| `Space` | Jump |
| `Q`, `E` | Change the measurement basis |
| `F` | Open the CHSH lab |
| Mouse drag | Orbit the camera |

## Build

```bash
bun run build
```

Bun writes the production files to `dist/`.

## Start the production server

```bash
bun run start
```

## Test

```bash
bun test
```
