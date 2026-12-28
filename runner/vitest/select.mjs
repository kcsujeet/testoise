// select.mjs <cli.json> <out.json>: which test files a command line means, asked of the project's Vitest itself, so that name
// filters, --project, --shard, --changed, related, --dir and --exclude mean what they mean there.
import fs from "node:fs";
import { vitestOf } from "./translate.mjs";

const cli = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const { createVitest } = await vitestOf(process.cwd());
const options = { watch: false, run: true, reporters: [] };
for (const k of [
	"config",
	"root",
	"project",
	"changed",
	"related",
	"shard",
	"dir",
	"passWithNoTests",
])
	if (cli[k] !== undefined) options[k] = cli[k];
if (cli.exclude) options.cliExclude = cli.exclude;
const vitest = await createVitest("test", options);
let specs = await vitest.getRelevantTestSpecifications(cli.filters);
if (vitest.config.shard)
	specs = await new vitest.config.sequence.sequencer(vitest).shard(specs);
fs.writeFileSync(
	process.argv[3],
	JSON.stringify(specs.map((s) => [s.project.name, s.moduleId])),
);
// (what the reporter says of --changed and related)
if (vitest._sourceFilterResult)
	fs.writeFileSync(
		process.argv[3] + ".filtered",
		JSON.stringify({
			result: vitest._sourceFilterResult,
			related: vitest.config.related,
		}),
	);
await vitest.close();
process.exit(0);
