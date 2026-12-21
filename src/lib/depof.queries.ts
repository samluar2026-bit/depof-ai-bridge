import { queryOptions } from '@tanstack/react-query';
import { fetchSpaces, fetchFiles, fetchSpaceRoles, fetchSpaceSources, fetchSpace } from './depof.functions';
export const spacesOptions = (offset = 0) => queryOptions({ queryKey: ['depof-spaces', offset], queryFn: () => fetchSpaces({ data: { offset } }), staleTime: 30000 });
export const filesOptions = (spaceId: string) => queryOptions({ queryKey: ['depof-files', spaceId], queryFn: () => fetchFiles({ data: { spaceId } }) });
export const rolesOptions = (spaceIds: string[], name: string) => queryOptions({ queryKey: ['depof-roles', spaceIds, name], queryFn: () => fetchSpaceRoles({ data: { spaceIds, name } }), staleTime: 30000 });
export const sourcesOptions = (spaceId: string) => queryOptions({ queryKey: ['depof-sources', spaceId], queryFn: () => fetchSpaceSources({ data: { spaceId } }) });
export const spaceOptions = (spaceId: string) => queryOptions({ queryKey: ['depof-space', spaceId], queryFn: () => fetchSpace({ data: { spaceId } }), staleTime: 30000 });
