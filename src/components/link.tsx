"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Link for the staff and customer areas. Every page there is dynamic (live database data),
 * so Next's automatic prefetching would render each linked page in the background as soon
 * as the link scrolls into view — dozens of database-heavy requests per screen, enough to
 * get requests turned away on the Hobby plan. So prefetching is off; pages load on click.
 */
export default function Link({ prefetch, ...props }: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={prefetch ?? false} {...props} />;
}
