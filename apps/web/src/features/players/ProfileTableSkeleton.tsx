import { TableSkeletonRows } from '../../components/LoadingState';

export function ProfileTableSkeleton({ columns }: { columns: readonly string[] }) {
  const recent = columns.includes('matchId');
  return (
    <TableSkeletonRows
      columns={columns}
      rows={recent ? 10 : 5}
      alignRight={recent ? ['eloDelta', 'K/D', 'DMR', 'destruction', 'losses', 'objectives'] : []}
      center={recent ? ['result'] : []}
      compact
    />
  );
}
