import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAssistantKey } from "@/lib/data/assistant";
import { AssistantKeyForm } from "@/components/settings/assistant-key-form";

/**
 * The person's own key for the assistant built into this app.
 *
 * With it, the drawer runs on their account rather than the instance's, is
 * not rationed by the instance's daily cap, and appears even on an instance
 * whose admin never added a key. Connecting Claude or ChatGPT over MCP needs
 * no key at all and is usually better; this is for people who want the
 * drawer beside their work.
 */
export async function AssistantKeyPanel({
  userId,
  instanceConfigured,
}: {
  userId: string;
  instanceConfigured: boolean;
}) {
  const key = await getAssistantKey(userId);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-[15px]">Your own key for the built-in assistant</CardTitle>
        <p className="text-muted-foreground text-[12.5px]">
          {instanceConfigured
            ? "This instance has an assistant already, with a daily limit. Add your own Anthropic key and your messages run on your account instead, with no limit from here."
            : "Add your own Anthropic key and an assistant appears beside your work, billed to your account. Connecting Claude or ChatGPT above needs no key, and does everything this does."}{" "}
          The key is stored for your account only. It is never shown again, never exported, and no tool can read it.
        </p>
      </CardHeader>
      <CardContent>
        <AssistantKeyForm initial={{ set: key.set, hint: key.hint, model: key.model }} />
      </CardContent>
    </Card>
  );
}
