import { models, table, type Kind } from '@/lib/catalog';

/** The current models of one kind, read from the API. */
export async function ModelTable({ kind }: { kind: Kind }) {
  const { head, rows } = table(await models(), kind);
  if (!rows.length)
    return <p>See the <a href="https://www.agentcommons.io/models">model catalogue</a> for the current list.</p>;
  return (
    <div className="my-6 overflow-x-auto">
      <table>
        <thead><tr>{head.map((name) => <th key={name}>{name}</th>)}</tr></thead>
        <tbody>
          {rows.map(([name, id, ...rest]) => (
            <tr key={id}>
              <td className="whitespace-nowrap">{name}</td>
              <td><code>{id}</code></td>
              {rest.map((value, index) => <td key={index} className="whitespace-nowrap">{value}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
