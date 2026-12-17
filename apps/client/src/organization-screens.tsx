import { useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { organization } from "./runtime";
import { organizationMutations } from "./organization";

export function useOrganizationMutations(userId: string) {
  const cache = useQueryClient();
  return useMemo(() => organizationMutations(organization, cache, userId), [cache, userId]);
}
