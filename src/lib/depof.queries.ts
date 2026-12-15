import { queryOptions } from '@tanstack/react-query';
import { fetchSpaces, fetchFiles } from './depof.functions';
export const spacesOptions = (offset = 0) => queryOptions({ queryKey: ['depof-spaces', offset], queryFn: () => fetchSpaces({ data: { offset } }), staleTime: 30000 });
export const filesOptions = (spaceId: string) => queryOptions({ queryKey: ['depof-files', spaceId], queryFn: () => fetchFiles({ data: { spaceId } }) });
