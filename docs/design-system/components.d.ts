import type * as React from 'react';
export type BacnetType = 'AI'|'AO'|'AV'|'BI'|'BO'|'BV'|'MI'|'MO'|'MV'|'CA'|'EE'|'LP'|'NC'|'SC'|'TL';
export type IconName = 'menu'|'plus'|'search'|'chevron'|'copy'|'trash'|'close'|'spec'|'building'|'cabinet'|'sps'|'system'|'catalog'|'network'|'bell'|'help'|'collapse'|'undo'|'redo'|'external'|'document'|'warning'|'settings'|'arrow'|'folder';
export interface IconProps { name: IconName; label?: string; className?: string }
export declare function Icon(props: IconProps): React.ReactElement;
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { variant?: 'secondary'|'primary'|'accent'|'ghost'|'danger'; size?: 'md'|'sm'; icon?: IconName }
export declare function Button(props: ButtonProps): React.ReactElement;
export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { icon: IconName; label: string; size?: 'md'|'sm'; danger?: boolean }
export declare function IconButton(props: IconButtonProps): React.ReactElement;
export interface SearchInputProps extends React.InputHTMLAttributes<HTMLInputElement> { label?: string }
export declare function SearchInput(props: SearchInputProps): React.ReactElement;
export interface FieldProps { label: string; onMultilineChange?: (text: string) => void; dirty?: boolean; id?: string; type?: 'text'|'email'|'date'|'file'; accept?: string; min?: string; max?: string; autoComplete?: string; name?: string; value?: string; defaultValue?: string; onChange?: React.ChangeEventHandler<HTMLInputElement|HTMLSelectElement>; placeholder?: string; required?: boolean; mono?: boolean; inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode']; maxLength?: number; options?: { value: string; label: string }[]; hint?: string; error?: string }
export declare function Field(props: FieldProps): React.ReactElement;
export interface InlineInputProps extends React.InputHTMLAttributes<HTMLInputElement> { dirty?: boolean }
export declare function InlineInput(props: InlineInputProps): React.ReactElement;
export interface ToggleProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> { label: string }
export declare function Toggle(props: ToggleProps): React.ReactElement;
export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { active?: boolean }
export declare function Chip(props: ChipProps): React.ReactElement;
export interface TypeBadgeProps { type: BacnetType; count?: number }
export declare function TypeBadge(props: TypeBadgeProps): React.ReactElement;
export interface FlagProps { kind?: 'hw'|'alarm'|'u'|'deviation'; children?: React.ReactNode }
export declare function Flag(props: FlagProps): React.ReactElement;
export interface TagProps { variant?: 'code'|'count'; className?: string; children?: React.ReactNode }
export declare function Tag(props: TagProps): React.ReactElement;
export interface TypeRailProps { compact?: boolean; counts: Partial<Record<BacnetType, number>>; active?: BacnetType; onSelect?: (type: BacnetType) => void }
export declare function TypeRail(props: TypeRailProps): React.ReactElement;
export interface MetaItem { label: string; value: string; editable?: boolean; dirty?: boolean; tone?: 'ok'|'bad'|'accent' }
export interface MetaBarProps { items: MetaItem[] }
export declare function MetaBar(props: MetaBarProps): React.ReactElement;
export interface TreeProps { label: string; children?: React.ReactNode }
export declare function Tree(props: TreeProps): React.ReactElement;
export interface TreeNodeProps { kind: 'building'|'cabinet'|'sps'|'system'; code?: string; name: string; count?: string; open?: boolean; selected?: boolean; onClick?: () => void; onToggle?: () => void }
export declare function TreeNode(props: TreeNodeProps): React.ReactElement;
export interface BreadcrumbProps { items: { label: string; kind?: 'code'|'sps'|'system'|'current' }[] }
export declare function Breadcrumb(props: BreadcrumbProps): React.ReactElement;
export interface PanelHeaderProps { label?: string; title?: React.ReactNode; subtitle?: string; actions?: React.ReactNode }
export declare function PanelHeader(props: PanelHeaderProps): React.ReactElement;
export interface FieldDeviceRowProps { responsibility?: "P" | "U"; layout?: "table" | "list"; code: string; name: string; subtitle?: string; objectCount?: number; open?: boolean; defaultOpen?: boolean; onToggle?: (open: boolean) => void; onSpec?: () => void; onDuplicate?: () => void; onDelete?: () => void; children?: React.ReactNode }
export declare function FieldDeviceRow(props: FieldDeviceRowProps): React.ReactElement;
export interface ObjectRow { /** Schlüssel der Zeile; ohne Angabe der Object Name. */ id?: string; type: BacnetType; address: string; name: string; description: string; stateText?: string; nc?: number; hw?: Partial<Record<'DO'|'AO'|'DI'|'AI', number>>; alarm?: boolean; role?: 'P'|'U'; deviation?: boolean; optional?: boolean; active?: boolean }
export type ObjectEditColumn = 'description' | 'stateText' | 'nc';
export type ObjectColumn = 'Typ' | 'Adr.' | 'BACnet Object Name' | 'Description' | 'Zustandstext' | 'NC' | 'Flags' | 'Aktiv';
export interface ObjectTableProps { columns?: ReadonlyArray<ObjectColumn>; renderDetail?: (row: ObjectRow) => React.ReactNode; renderFlags?: (row: ObjectRow, flags: React.ReactNode) => React.ReactNode; renderNameAction?: (row: ObjectRow) => React.ReactNode; renderActions?: (row: ObjectRow) => React.ReactNode; rows: ObjectRow[]; onToggle?: (row: ObjectRow, active: boolean) => void; /** Bearbeitbare Zelle, z. B. ein InlineInput mit Entwurfsstand (FA-554); undefined/null zeigt den Wert lesend. */ renderEdit?: (row: ObjectRow, column: ObjectEditColumn) => React.ReactNode }
export declare function ObjectTable(props: ObjectTableProps): React.ReactElement;
export interface TemplateObject { type: BacnetType; address: string; text: string; optional?: boolean }
export interface TemplateCardProps { category: string; pattern: string; title: string; objects: TemplateObject[]; defaultOpen?: boolean; /** Ohne Handler kein Knopf «Kopieren & Erstellen» (reine Bibliothek). */ onCreate?: () => void }
export declare function TemplateCard(props: TemplateCardProps): React.ReactElement;
export interface DialogProps { open: boolean; title: string; wide?: boolean; inline?: boolean; onRequestClose?: () => void; onClose?: () => void; footer?: React.ReactNode; children?: React.ReactNode }
export declare function Dialog(props: DialogProps): React.ReactElement;
export type DraftStatusProps = { saving: boolean } & ({ fields: number } | { dirty: boolean });
export declare function DraftStatus(props: DraftStatusProps): React.ReactElement;
export interface ToastProps { tone?: 'info'|'ok'|'bad'; onClose?: () => void; children?: React.ReactNode }
export declare function Toast(props: ToastProps): React.ReactElement;
export interface EmptyStateProps { title: string; text?: string; action?: React.ReactNode }
export declare function EmptyState(props: EmptyStateProps): React.ReactElement;
declare global { interface Window { InfraLink: { Icon: typeof Icon; Button: typeof Button; IconButton: typeof IconButton; SearchInput: typeof SearchInput; Field: typeof Field; InlineInput: typeof InlineInput; Toggle: typeof Toggle; Chip: typeof Chip; TypeBadge: typeof TypeBadge; Flag: typeof Flag; Tag: typeof Tag; TypeRail: typeof TypeRail; MetaBar: typeof MetaBar; Tree: typeof Tree; TreeNode: typeof TreeNode; Breadcrumb: typeof Breadcrumb; PanelHeader: typeof PanelHeader; FieldDeviceRow: typeof FieldDeviceRow; ObjectTable: typeof ObjectTable; TemplateCard: typeof TemplateCard; Dialog: typeof Dialog; Toast: typeof Toast; EmptyState: typeof EmptyState } } }
