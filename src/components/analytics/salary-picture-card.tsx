import { BanknoteIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { salaryPicture } from "@/lib/data/salary-picture";
import { shortMoney } from "@/lib/salary";
import { FadeIn } from "@/components/motion";

/**
 * What the roles you are after pay, from your own postings, feed and offers.
 * One row per title and currency, with how many figures stand behind it,
 * because a median of three is an example and not a rate.
 *
 * Draws nothing until there is at least one figure: an empty pay card on a
 * new account explains nothing the first posting with a range will not.
 */
export async function SalaryPictureCard({
  userId,
  delay = 0,
}: {
  userId: string;
  delay?: number;
}) {
  const picture = await salaryPicture(userId, { limit: 6 });
  if (picture.groups.length === 0) return null;
  const total =
    picture.sources.postings + picture.sources.feed + picture.sources.offers;

  return (
    <FadeIn delay={delay}>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-[15px]">
            <BanknoteIcon className="text-muted-foreground size-4" />
            What these roles pay
          </CardTitle>
          <p className="text-faint text-[11.5px]">
            A year&apos;s pay, from {total} figure{total === 1 ? "" : "s"} you
            collected: {picture.sources.postings} on your board,{" "}
            {picture.sources.feed} from the jobs feed, {picture.sources.offers}{" "}
            offer
            {picture.sources.offers === 1 ? "" : "s"}. Not market data.
          </p>
        </CardHeader>
        <CardContent>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-faint text-left text-[11px]">
                <th className="pb-1.5 font-medium">Title</th>
                <th className="pb-1.5 font-medium">Typical range</th>
                <th className="pb-1.5 font-medium">Offers</th>
                <th className="nums pb-1.5 text-right font-medium">Figures</th>
              </tr>
            </thead>
            <tbody>
              {picture.groups.map((group) => (
                <tr
                  key={`${group.title}-${group.currency}`}
                  className="border-border/60 border-t"
                >
                  <td className="py-1.5 pr-2 capitalize">{group.title}</td>
                  <td className="nums py-1.5 pr-2">
                    {group.medianMin !== null && group.medianMax !== null
                      ? `${shortMoney(group.medianMin, group.currency)}–${shortMoney(group.medianMax, group.currency)}`
                      : "—"}
                    {group.reachFloor && group.reachFloor.of > 0 && (
                      <span className="text-faint ml-1.5 text-[11px]">
                        {group.reachFloor.count} of {group.reachFloor.of} reach
                        your floor
                      </span>
                    )}
                  </td>
                  <td className="nums py-1.5 pr-2">
                    {group.offers.length > 0
                      ? group.offers
                          .map(
                            (offer) =>
                              `${offer.company} ${shortMoney(offer.base, group.currency)}`,
                          )
                          .join(", ")
                      : "—"}
                  </td>
                  <td className="nums text-muted-foreground py-1.5 text-right">
                    {group.count}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </FadeIn>
  );
}
