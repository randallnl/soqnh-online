export function PublicRegionFilter({ label = "Region", region, options }: { label?: string; region: string; options: string[] }) {
	return <label><span>{label}</span><select name="region" key={region} defaultValue={region} onChange={(event) => event.currentTarget.form?.requestSubmit()}>
		<option value="">All regions</option>
		{(region && !options.includes(region) ? [region, ...options] : options).map((value) => <option key={value} value={value}>{value}</option>)}
	</select></label>;
}
