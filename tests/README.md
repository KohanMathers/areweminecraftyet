# Parity tests

Automated tests for every feature on the site. Each feature in `features.json` has one test in `tests/features/<category>/`. The test drives real Minecraft clients (mineflayer bots and raw protocol clients) against a running server and checks that the server behaves as vanilla does.

The feature list comes from the decompiled 26.3 server jar and its bundled data. The tests also run against servers on older versions; see [Minecraft versions](#minecraft-versions).

## Setup

A recent Node.js (developed on Node 26) and git.

```sh
cd tests
npm run setup
```

Upstream mineflayer and node-minecraft-protocol stop at 26.1. `setup.js` fetches the open 26.3 pull requests at pinned commits and merges them. It also adds 26.2 to their version lists: minecraft-data already has its protocol.

## Running against a server

Start the server with the reference settings:

| setting                                            | value                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| version                                            | any of 1.20.1, 1.21.8, 1.21.11, 26.1, 26.2, 26.3; offline mode (`online-mode=false`) |
| `level-seed`                                       | `8675309`, on a fresh world (world generation answers are recorded for this seed)    |
| `difficulty` / `gamemode`                          | `normal` / `survival`                                                                |
| `view-distance` / `simulation-distance`            | `8` / `8`                                                                            |
| `max-players` / `motd`                             | `20` / `Parity reference server`                                                     |
| `spawn-protection`                                 | `0`                                                                                  |
| `white-list` / `allow-flight`                      | `false` / `false`                                                                    |
| `pvp` / `hardcore` / `force-gamemode`              | `true` / `false` / `false`                                                           |
| `player-idle-timeout` / `pause-when-empty-seconds` | `0` / `60`                                                                           |
| `max-world-size`                                   | `29999984`                                                                           |
| RCON                                               | on (lets the harness op the test accounts and set game rules)                        |
| query                                              | on, if the server supports it                                                        |

Then run:

```sh
node run.js --port=25565 --rcon-port=25575 --rcon-password=secret
node run.js --port=25565 --category=world/fluids,redstone   # a subset
node run.js --port=25565 --only='enchant-*,mace'           # by id, with * wildcards
```

Without RCON, op the test accounts (`ParityA`, `ParityB`, ...) yourself. Tests that restart the server (persistence) need `--restart-cmd="docker restart mc"`. Without it they are reported as untested.

To update your server's file on the site in one go:

```sh
node run.js --port=25565 --rcon-port=25575 --rcon-password=secret --server=pumpkin --write
```

### Testing a server from scratch, step by step

1. `npm run setup` once (see Setup).
2. Start the server on a fresh world with the reference settings above.
3. Turn on RCON. Turn on query if the server has it.
4. Work out how to restart it from a shell (for example `docker restart mc`, or a script).
5. Optional: start a second copy in online mode (`online-mode=true`, another port).
6. Run, giving the harness everything it can use:

   ```sh
   node run.js --port=25565 --rcon-port=25575 --rcon-password=secret --query-port=25565 --restart-cmd="docker restart mc" --online-port=25566 --server=pumpkin --write
   ```

7. Commit the updated `servers/pumpkin.yaml`.

A test that needs something you did not give it (`--restart-cmd`, `--online-port`, query, RCON) is reported as untested, and its feature keeps whatever status the file already had (incomplete for a feature never tested).

### Splitting a run over several servers

A full run takes a few hours on one server. To go faster, start several copies of the server, each on a fresh world with the reference settings and its own ports, and give each a share with `--shard=i/n`:

```sh
node run.js --port=25565 --rcon-port=25575 --rcon-password=secret --server=pumpkin --write --shard=1/4 &
node run.js --port=25566 --rcon-port=25576 --rcon-password=secret --server=pumpkin --write --shard=2/4 &
node run.js --port=25567 --rcon-port=25577 --rcon-password=secret --server=pumpkin --write --shard=3/4 &
node run.js --port=25568 --rcon-port=25578 --rcon-password=secret --server=pumpkin --write --shard=4/4 &
wait
```

Each copy needs its own ports and its own restart command (for example
`--restart-cmd="docker restart mc-1"`). The online-mode copy (`--online-port`) can be shared:
only one test uses it.

Shares are balanced by how long each test takes on vanilla (`fixtures/durations.json`, kept up to
date by `vanilla.js`), so the copies finish at about the same time. Each shard merges its results into `servers/pumpkin.yaml` as it finishes. The copies must be separate servers: tests change game rules, time and weather, and some stop the
server or need nobody else online, so two shards cannot share one.

This writes `servers/pumpkin.yaml`. A feature is **complete** when every check passes, **inDev** when some do, and **incomplete** when none do.

A test that falls short is run once more at the end of the run, and the better result stands: on a busy machine a test can miss its moment, but a server that really differs from vanilla fails both times. `--retries=0` turns this off; results that needed the retry are marked "(on retry)".

Tests build their own arena high above the terrain (a stone floor with glass walls at y 200, far from spawn). Before the run, the harness turns off the daylight and weather cycles and natural spawning. Tests that need them turn them back on and restore them.

## Minecraft versions

The harness reads the server's protocol number from its status ping and plays that version: 1.20.1, 1.21.8, 1.21.11, 26.1, 26.2 and 26.3 are the tested ones (`lib/version.js`, `TARGETS`). `--version=<v>` insists on one.

## Checking the tests against vanilla

```sh
node vanilla.js                       # downloads the 26.3 server jar, runs everything on a fresh world
node vanilla.js --category=blocks --keep-running
node vanilla.js --shards=4                # four vanilla servers at once (ports 25611, 25711, ...)
node vanilla.js --version=1.21.8 --shards=4   # the same against another version
node vanilla.js --version=1.20.1 --download   # only fetch that jar
```

`vanilla.js` fails unless every check passes. Run it after changing or adding a test, against the reference version and against each other version the change could affect. `--java=<path>` picks the JVM (26.x needs Java 25; 1.20.1 needs at least 17). Only reference runs update `fixtures/durations.json`. `--keep-running` leaves the server up on port 25611 (RCON 25612, password `parity`). You can then iterate on a single test with `node run.js --port=25611 --rcon-port=25612 --rcon-password=parity --only=...`.

## Recorded vanilla answers

Some expected values are recorded from vanilla rather than written by hand, one folder per version:

- `fixtures/<version>/worldgen.json`: the world generation probes (terrain heights, biomes, ores, structures) for seed 8675309. Record it with `tools/capture-worldgen.js` on a fresh world.
- `fixtures/<version>/mobs.json`: every mob's starting health and base attributes. Record it with `tools/capture-mobs.js`.

Both tools ask the server which version it runs and write to that version's folder. The 26.3 recordings also decide which mob and structure features exist. To record another version:

```sh
node vanilla.js --version=1.21.8 --keep-running --only=status-ping   # leaves a fresh 1.21.8 world up
node tools/capture-worldgen.js --port=25611 --rcon-port=25612
node tools/capture-mobs.js --port=25611 --rcon-port=25612
```

## Writing a test

Feature modules declare features with `section()`:

```js
const { section } = require("../../lib/define");

module.exports = section("world", "fluids", {
  "water-flow": {
    name: "Water flow",
    description: "What vanilla does, in a sentence or two; this is shown on the site.",
    weight: 0.4,             // 0.1 (trivial) .. 1.0 (a whole system)
    since: "1.21",           // optional: the release that added it, if newer than 1.20.1
    async run(t) {
      await t.bot("A");      // an opped bot in the arena (creative unless { gamemode })
      await t.setblock(t.at(2, 0, 0), "minecraft:water");
      t.check("it spreads", await t.until(async () => t.isBlock(t.at(3, 0, 0), "minecraft:water"), { timeout: 2000 }));
    },
  },
});
```

`t` offers `bot`, `cmd` (a command, with its translation keys), `at` (arena offsets), `setblock`, `fill`, `summon`, `isBlock`, `capture` (record packets), `until`, `check`, `equal`, `near` and `onCleanup`, plus `version`, `atLeast`, `before` and `data` for version differences. Write raw packets through `lib/packets.js` when it has them.

After adding or renaming features, run `node catalogue.js --write`. It regenerates `features.json` and `servers/template.yaml`, and adds new features to every server's file as incomplete. CI runs `node catalogue.js` to check they are in step.
