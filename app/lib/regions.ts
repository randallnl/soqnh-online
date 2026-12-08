export const dashboardRegions = [
	"Great North Woods", "White Mountains", "Lakes Region", "Dartmouth-Lake Sunapee Region",
	"Monadnock Region", "Merrimack Valley", "Seacoast", "North Country",
] as const;

export const regionOptions = [...dashboardRegions, "Statewide", "National"] as const;
export function regionPath(region: typeof dashboardRegions[number]) {
	return "/regions/" + region.toLowerCase().replaceAll(" ", "-");
}
