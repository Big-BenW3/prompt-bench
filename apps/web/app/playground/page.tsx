import PlaygroundForm from "@/components/PlaygroundForm";
import { PageHeader } from "@/components/ui";
import { getProviderStatus } from "@/lib/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function PlaygroundPage() {
  return (
    <div>
      <PageHeader
        title="Playground"
        subtitle="One prompt, many models, side by side. Runs are saved like any other benchmark run."
      />
      <PlaygroundForm providers={getProviderStatus()} />
    </div>
  );
}
