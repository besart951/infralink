# T-03, #127. Windows mit lokalem Excel, in einer eigenen PowerShell starten.
# Nur die zwei unveränderten, von InfraLink erzeugten XLSX-Downloads prüfen.
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string]$Reference,
    [Parameter(Mandatory)] [string]$Working
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Test-InfraLinkDownload([string]$Path, [bool]$IsReference) {
    $file = Get-Item -LiteralPath $Path
    if ($file.Extension -ne '.xlsx') { throw 'Nur lokale XLSX-Downloads sind zugelassen.' }
    $hash = (Get-FileHash -LiteralPath $file.FullName).Hash
    # UpdateLinks=0, ReadOnly=true. Normales Öffnen ohne Reparaturmodus.
    $book = $excel.Workbooks.Open($file.FullName, 0, $true)
    try {
        if (!$book.ReadOnly -or $book.HasVBProject -or $book.FileFormat -ne 51) {
            throw 'XLSX muss im Originalformat, makrofrei und schreibgeschützt sein.'
        }
        $sheets = $book.Worksheets
        if ($IsReference) {
            if ($sheets.Count -ne 9 -or $sheets.Item(1).Name -ne 'Referenzausgabe' -or
                $sheets.Item(2).Name -ne 'Quellzeilen' -or $sheets.Item(2).UsedRange.Rows.Count -ne 18) {
                throw 'Unvollständige Herkunft in der Referenzausgabe.'
            }
        } elseif ($sheets.Count -ne 7) { throw 'Unerwartete Blätter im Arbeitsstand.' }
        $expected = @{ AAA = 663; BAA = 820; CAA = 407 }
        foreach ($ga in $expected.Keys) {
            $sheet = $sheets.Item("Projekt Controller $ga")
            $last = $sheet.UsedRange.Row + $sheet.UsedRange.Rows.Count - 1
            $names = $sheet.Range("B19:B$last").Value2
            $objects = @($names | Where-Object { $_ -cmatch '_([A-Z]{2}[0-9]{2}|NC[0-9]{3})$' })
            if ($objects.Count -ne $expected[$ga]) { throw "Objektzahl für $ga stimmt nicht." }
        }
        foreach ($name in @('Definition AT Funktionen', 'Beilage B2 | Zustandtexte', 'Beilage B3 | Meldeklassen', 'Beilage B4 | Bezeichnung')) {
            if ($sheets.Item($name).UsedRange.Rows.Count -lt 2) { throw "Leere Beilage $name" }
        }
        [PSCustomObject]@{ Excel = $excel.Version; Reference = $IsReference; Sheets = $sheets.Count; Objects = 1890 }
    } finally {
        $book.Close($false)
    }
    if ($hash -ne (Get-FileHash -LiteralPath $file.FullName).Hash) { throw 'Download verändert.' }
}

$excel = New-Object -ComObject Excel.Application
try {
    $excel.Visible = $false
    $excel.DisplayAlerts = $false
    $excel.AutomationSecurity = 3
    $excel.EnableEvents = $false
    Test-InfraLinkDownload $Reference $true
    Test-InfraLinkDownload $Working $false
} finally {
    $excel.Quit()
    [void][System.Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel)
}
