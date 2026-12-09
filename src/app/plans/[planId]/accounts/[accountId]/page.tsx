import { RegisterScreen } from "@/components/register/RegisterScreen";

export default async function SingleAccountPage({
  params,
}: {
  params: Promise<{ accountId: string }>;
}) {
  const { accountId } = await params;
  return <RegisterScreen accountId={accountId} />;
}
