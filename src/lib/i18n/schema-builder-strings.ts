/**
 * #2836 — strings for the memory-settings schema form builder.
 * Same pattern as `delete-memory-strings.ts`: every user-visible string goes
 * through `t(id, defaultText)`. IDs live under `memory.schema-builder.*`.
 */

import { t } from './t';

const p = 'memory.schema-builder';

export const schemaBuilderStrings = {
  typeLabels: {
    text: (): string => t(`${p}.type.text`, 'Text'),
    number: (): string => t(`${p}.type.number`, 'Number'),
    datetime: (): string => t(`${p}.type.datetime`, 'Date and time'),
    boolean: (): string => t(`${p}.type.boolean`, 'Yes or no'),
    enum: (): string => t(`${p}.type.enum`, 'One of a list'),
  } as Record<string, () => string>,

  empty: (): string => t(`${p}.empty`, 'No collections yet.'),
  collectionName: (): string => t(`${p}.collection-name`, 'Collection name'),
  addCollection: (): string => t(`${p}.add-collection`, 'Add collection'),
  removeCollection: (): string => t(`${p}.remove-collection`, 'Remove'),
  removeCollectionLabel: (name: string): string =>
    t(`${p}.remove-collection-label`, 'Remove collection {name}', { name }),
  strict: (): string => t(`${p}.strict`, 'Only declared fields allowed'),
  noFields: (): string => t(`${p}.no-fields`, 'No fields yet. A collection needs at least one.'),

  fieldName: (): string => t(`${p}.field-name`, 'Field name'),
  fieldType: (): string => t(`${p}.field-type`, 'Type'),
  fieldTypeLabel: (name: string): string => t(`${p}.field-type-label`, 'Type of {name}', { name }),
  required: (): string => t(`${p}.required`, 'Required'),
  requiredLabel: (name: string): string => t(`${p}.required-label`, '{name} is required', { name }),
  addField: (): string => t(`${p}.add-field`, 'Add field'),
  removeField: (): string => t(`${p}.remove-field`, 'Remove'),
  removeFieldLabel: (name: string): string => t(`${p}.remove-field-label`, 'Remove field {name}', { name }),

  values: (): string => t(`${p}.values`, 'Allowed values'),
  valuesLabel: (name: string): string => t(`${p}.values-label`, 'Allowed values of {name}', { name }),
  typesHelp: (): string =>
    t(`${p}.types-help`, "Field types: text, number, datetime, boolean, enum. A declared field's type is also its query cast."),
  valuesAdvanced: (): string =>
    t(`${p}.values-advanced`, 'These values contain line breaks or edge spaces. Edit them in Advanced JSON.'),
  valuesHelp: (): string => t(`${p}.values-help`, 'One value per line.'),

  nameInvalid: (): string =>
    t(`${p}.name-invalid`, 'Use letters, numbers, underscores and hyphens, up to 64 characters.'),
  nameTaken: (): string => t(`${p}.name-taken`, 'That name is already used.'),

  cannotBuild: (): string =>
    t(`${p}.cannot-build`, 'The JSON below is not a schema the form can show. Fix it there to use the form again.'),

  notRetroactive: (): string =>
    t(`${p}.not-retroactive`, 'Saving applies to writes from now on. Existing nodes are not checked.'),
};
