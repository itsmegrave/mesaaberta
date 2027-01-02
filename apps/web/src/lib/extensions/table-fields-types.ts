import type { Component } from 'svelte';
import type { TableFieldsCard } from '@mesaaberta/core/server/extensions/contract';
import type { TableFormValues } from '#lib/tables/form-values.js';

// Kept out of `panels.ts`, which a private build replaces whole: these types stay the same there.

/** What an extension's fields on a table's form are given. */
export type TableFieldsProps = {
  card: TableFieldsCard;
  /** The name its control for this field must have, so the form sends it to the extension. */
  name: (field: string) => string;
  /** The code the extension refused a field with on the last save, if it did. */
  error: (field: string) => string | undefined;
  /** The kind of table ticked on the form right now. */
  kind: TableFormValues['kind'];
};
export type TableFieldsComponent = Component<TableFieldsProps>;
