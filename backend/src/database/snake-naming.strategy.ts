import { DefaultNamingStrategy, type NamingStrategyInterface } from 'typeorm';

const toSnake = (s: string) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/__+/g, '_')
    .toLowerCase();

/** Maps camelCase properties to snake_case columns (createdAt -> created_at). */
export class SnakeNamingStrategy
  extends DefaultNamingStrategy
  implements NamingStrategyInterface
{
  override columnName(
    propertyName: string,
    customName: string | undefined,
    embeddedPrefixes: string[],
  ): string {
    return customName ?? toSnake([...embeddedPrefixes, propertyName].join('_'));
  }

  override joinColumnName(
    relationName: string,
    referencedColumnName: string,
  ): string {
    return toSnake(`${relationName}_${referencedColumnName}`);
  }
}
