import Image from "next/image";
import Link from "next/link";
import { collaboratorsForEvent } from "@/data/collaborations";
import { publishedArticle } from "@/data/news";
import { rocketLeagueEventId, type PublicEvent } from "@/lib/community-contract";
import { publicCommunityEvent } from "@/lib/community-events";
import { nextHomepageEvent } from "@/lib/homepage-activity";
import { getLiveCreators } from "@/lib/twitch-live";
import { Button } from "@/components/ui/Button";

const titleStyle = "break-words font-display text-3xl font-black leading-tight text-white sm:text-4xl";

export async function WhatsOn({ valorantEvent }: { valorantEvent: Promise<PublicEvent> }) {
  const [live, ...otherLive] = await getLiveCreators();
  if (live) {
    return <>
      <p className="mb-3 flex items-center gap-2 text-sm font-bold text-volt"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-volt" />Live on Twitch{live.game ? ` · ${live.game}` : ""}</p>
      <h3 className={titleStyle}>{live.name}</h3>
      {live.title && <p className="mt-3 break-words text-sm leading-6 text-steel">{live.title}</p>}
      <Button className="mt-5" href={`https://www.twitch.tv/${live.login}`} target="_blank" rel="noreferrer">Watch stream</Button>
      {otherLive.length > 0 && <div className="mt-5 border-t border-white/10 pt-3">
        <p className="text-sm font-bold text-steel">Also live</p>
        <ul className="mt-1 flex flex-wrap gap-x-5">
          {otherLive.slice(0, 3).map((creator) => <li key={creator.login} className="min-w-0">
            <Link href={`https://www.twitch.tv/${creator.login}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center break-all text-sm font-bold text-ion hover:underline">{creator.name}</Link>
          </li>)}
        </ul>
      </div>}
    </>;
  }

  const event = nextHomepageEvent(await Promise.all([valorantEvent, publicCommunityEvent(rocketLeagueEventId, false)]));
  if (event) {
    const partner = collaboratorsForEvent(event.id)[0];
    return <>
      {partner && <Image src={partner.artwork} alt="" width={1920} height={396}
        sizes="(min-width: 1280px) 490px, (min-width: 1024px) 42vw, calc(100vw - 88px)"
        className="mb-5 h-auto w-full rounded-md border border-white/15" />}
      <p className="mb-3 text-sm font-bold text-ion">Next event</p>
      <h3 className={titleStyle}>{event.title}</h3>
      {event.detail && <p className="mt-3 text-sm leading-6 text-steel">{event.detail}</p>}
      <Button className="mt-5" href={event.href}>View event</Button>
    </>;
  }

  const spotlight = publishedArticle("meet-the-team-behind-xenon");
  return <>
    <p className="mb-3 text-sm font-bold text-ion">Community spotlight</p>
    <h3 className={titleStyle}>{spotlight?.title ?? "Meet the Xenon community"}</h3>
    {spotlight && <p className="mt-3 text-sm leading-6 text-steel">{spotlight.summary}</p>}
    <Button className="mt-5" href={spotlight ? `/updates/${spotlight.slug}` : "/community"}>Meet the team</Button>
  </>;
}
