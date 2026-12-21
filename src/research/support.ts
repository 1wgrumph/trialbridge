import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { Evidence } from "../contracts/common.ts";
import {
	type Resource,
	type ResourcesRequest,
	type ResourcesResult,
	resourcesRequestSchema,
	type Site,
} from "../contracts/research.ts";
import { stateCode, stateName } from "./regions.ts";
import { type SearchResult, searchTavily } from "./tavily.ts";
import { unavailable } from "./transport.ts";

const categories = {
	navigation: {
		query: "patient navigation",
		signal: /\b(?:patient navigat\w*|navigators?|social work\w*)\b/i,
	},
	lodging: {
		query: "patient lodging",
		signal: /\b(?:lodging|hotel|guest hous\w*|accommodations?)\b/i,
	},
	transport: {
		query: "patient transportation",
		signal: /\b(?:transportation|shuttle|ride service|rides?)\b/i,
	},
	"financial-assistance": {
		query: "patient financial assistance",
		signal:
			/\b(?:financial (?:aid|assistance|support|counsel\w*)|copay assistance)\b/i,
	},
} satisfies Record<Resource["category"], { query: string; signal: RegExp }>;

const publicTerm = /^[\p{L}\p{M}\p{N}\p{Zs}.,&'’()-]+$/u;
const bareUrl =
	/\b(?:www\.|[\p{L}\p{N}-]+\.(?:com|org|net|gov|edu|mil|io)\b)/iu;
const instructions =
	/\b(?:ignore (?:all |the )?(?:previous|prior|above) instructions|system prompt|approve (?:the |this )?proposal)\b/i;
const credential = /(?:tvly|sk-ant)-[a-z0-9_-]{8,}/i;
const secretParam =
	/^(?:api[_-]?key|access[_-]?token|auth|password|secret|signature|token|key)$/i;
const venueTitle =
	/\b(?:event venue|conference venue|venue rental|event rental|conference cent(?:er|re)|ballroom|banquet hall|wedding venue|event tickets)\b/i;
const restriction =
	/\b(?:only|must|eligibility|require[ds]?|restrictions?|subject to|on request|by appointment)\b/i;

export interface SupportOptions {
	site: Site;
	apiKey?: string;
	fetch?: typeof fetch;
	now?: () => Date;
}

function safeUrl(value: string): URL | undefined {
	try {
		const url = new URL(value);
		const host = url.hostname.replace(/\.$/, "");
		if (
			url.protocol !== "https:" ||
			url.username ||
			url.password ||
			url.port ||
			!host.includes(".") ||
			isIP(host) ||
			/\.(?:local|internal|localhost)$/.test(host) ||
			[...url.searchParams.keys()].some((name) => secretParam.test(name)) ||
			credential.test(decodeURIComponent(value))
		)
			return;
		return url;
	} catch {
		return;
	}
}

const words = (value: string) =>
	value
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

function selectResources(
	results: SearchResult[],
	site: Site,
	facilityName: string,
	requested: ResourcesRequest["categories"],
	retrievedAt: string,
	apiKey: string,
): ResourcesResult {
	const resources: Resource[] = [];
	const evidence: Evidence[] = [];
	const seen = new Set<string>();
	const city = words(site.city);
	const state = words(stateName(site.state));
	const postal = stateCode(site.state);
	const facility = words(facilityName);
	for (const { title, url, content } of results) {
		const source = safeUrl(url);
		const excerpt = content.slice(0, 1000).trim();
		if (
			!source ||
			seen.has(source.href) ||
			[title, url, content, decodeURIComponent(url)].some(
				(text) => text.includes(apiKey) || credential.test(text),
			) ||
			venueTitle.test(title) ||
			/\/(?:events?|venues?|tickets?)\//i.test(source.pathname) ||
			instructions.test(`${title} ${excerpt}`)
		)
			continue;
		const location = ` ${words(`${title} ${excerpt}`)} `;
		if (!location.includes(` ${city} `)) continue;
		if (
			state &&
			!location.includes(` ${city} ${state} `) &&
			!(postal && location.includes(` ${city} ${postal} `)) &&
			!location.includes(` ${facility} `)
		)
			continue;
		const category = requested.find((item) =>
			categories[item].signal.test(excerpt),
		);
		if (!category) continue;

		seen.add(source.href);
		const id = createHash("sha256")
			.update(JSON.stringify([site.id, url, excerpt, retrievedAt]))
			.digest("hex");
		const evidenceId = `support-${id}`;
		const restrictions = excerpt
			.split(/(?<=[.!?])\s+/)
			.filter((sentence) => restriction.test(sentence));
		evidence.push({
			id: evidenceId,
			sourceType: "support",
			url,
			excerpt,
			locator: title,
			retrievedAt,
			mode: "live",
		});
		resources.push({
			id: `resource-${id}`,
			category,
			title,
			claim: excerpt,
			restrictions,
			evidenceIds: [evidenceId],
		});
	}
	return { status: "ok", mode: "live", transport: "mcp", resources, evidence };
}

export async function findSupport(
	input: ResourcesRequest,
	options: SupportOptions,
): Promise<ResourcesResult> {
	const request = resourcesRequestSchema.parse(input);
	const { apiKey, site } = options;
	if (
		request.siteId !== site.id ||
		request.facility !== site.facility ||
		request.city !== site.city ||
		request.state !== (site.state ?? "") ||
		site.country.trim().toLowerCase() !== "united states"
	) {
		throw new Error("Destination does not match the selected public site");
	}

	const facilityName = site.facility.replace(
		/\p{Zs}*\/ID#\p{Zs}*[0-9]+\p{Zs}*$/u,
		"",
	);
	const destination = [
		facilityName,
		site.city,
		...(site.state ? [site.state] : []),
	];
	if (
		destination.some(
			(value) =>
				!publicTerm.test(value) ||
				!words(value) ||
				bareUrl.test(value.normalize("NFKC")) ||
				credential.test(value) ||
				instructions.test(value),
		)
	) {
		throw new Error("Invalid public destination");
	}
	const requested = [...new Set(request.categories)];
	// Broad searches often return directory menus. Focus the query while keeping all requested categories eligible.
	const terms =
		requested.length > 2 && requested.includes("navigation")
			? ["patient navigation services"]
			: requested.map((category) => categories[category].query);
	const query = [...destination, ...terms].join(" ");
	if (query.length > 400)
		throw new Error("Public destination query exceeds limit");
	if (!apiKey || /[^\x21-\x7E]/.test(apiKey)) return unavailable(false);

	const outcome = await searchTavily(query, apiKey, options.fetch ?? fetch);
	if (outcome.status !== "ok")
		return unavailable(outcome.status === "before-send");
	const retrievedAt = (options.now ?? (() => new Date()))().toISOString();
	return selectResources(
		outcome.results,
		site,
		facilityName,
		requested,
		retrievedAt,
		apiKey,
	);
}
