<script lang="ts">
	import box from "$lib/components/box";
	import { isHttpError } from "@sveltejs/kit";
	import { onMount } from "svelte";
	import { toast } from "svelte-sonner";
	import { cachedGracefulRemoteQuery, getClientSessionUser } from "../states.svelte";
	import AcademicAnalysisCharts from "./academic-analysis-charts.svelte";
	import * as remotes from "./academic-analysis.remote";

	const sessionUser = getClientSessionUser();

	const academicAnalysis = cachedGracefulRemoteQuery(
		{ name: "academicAnalysis-v1", version: 1 },
		remotes.getAcademicAnalysis
	);

	async function loadAcademicAnalysis() {
		await academicAnalysis.load(sessionUser);

		if (academicAnalysis.data == null) {
			if (isHttpError(academicAnalysis.error)) {
				toast.error(academicAnalysis.error.body.message);
			} else {
				console.log(academicAnalysis.error);
				toast.error("Failed to load academic analysis");
			}
		}
	}

	onMount(async () => {
		await loadAcademicAnalysis();
	});
</script>

<svelte:head>
	<title>Academic Analysis / Retlab</title>
</svelte:head>

<box.Warning>Work in progress!</box.Warning>

{#if academicAnalysis.loading}
	<box.Loading>Loading academic analysis...</box.Loading>
{:else if academicAnalysis.data != null}
	<AcademicAnalysisCharts academicAnalysis={academicAnalysis.data} />
{:else}
	<box.Error>
		{isHttpError(academicAnalysis.error)
			? academicAnalysis.error.body.message
			: "Failed to load academic analysis"}
	</box.Error>
{/if}
