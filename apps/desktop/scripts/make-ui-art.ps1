# PLACEHOLDER ART: regenerates the interface art of the redesign (apps/desktop/assets/ui/, apps/desktop/assets/branding/brand-bonfire-sword.jpg) from the TRACKED concept artwork.
# The final version uses the individual production assets listed in apps/desktop/assets/ui/ASSETS.md; this script only keeps the placeholders reproducible.
# The artwork was generated for this project by OpenAI / ChatGPT at the owner's request (apps/desktop/assets/branding/PROVENANCE.md). Source images:
#   docs/ui-redesign/ds1tr-ui-redesign-banners.png   (the banner sheet: seven category banners)
#   docs/ui-redesign/ds1tr-ui-redesign-mockup.png    (the full mockup; only the settings cog is taken from it)
#   apps/desktop/assets/branding/ds1tr-icon-source.png (the application icon artwork; the brand sword is a crop of it)
# Only regions WITHOUT baked-in text are cut out: the application is bilingual and draws every title itself.
# Usage: powershell -ExecutionPolicy Bypass -File apps/desktop/scripts/make-ui-art.ps1
Add-Type -AssemblyName System.Drawing

$desktop = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent (Split-Path -Parent $desktop)
$banners = Join-Path $repo 'docs/ui-redesign/ds1tr-ui-redesign-banners.png'
$mockup = Join-Path $repo 'docs/ui-redesign/ds1tr-ui-redesign-mockup.png'
$icon = Join-Path $desktop 'assets/branding/ds1tr-icon-source.png'
$ui = Join-Path $desktop 'assets/ui'
$out = $ui
foreach ($folder in 'category-headers', 'tab-icons', 'decor') { New-Item -ItemType Directory -Force (Join-Path $ui $folder) | Out-Null }

$jpeg = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
function Save-Crop([System.Drawing.Bitmap] $source, [int[]] $rect, [int] $width, [int] $height, [string] $name) {
  $target = New-Object System.Drawing.Bitmap $width, $height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $g = [System.Drawing.Graphics]::FromImage($target)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.DrawImage($source, (New-Object System.Drawing.Rectangle 0, 0, $width, $height), $rect[0], $rect[1], $rect[2], $rect[3], [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $path = Join-Path $out $name
  if ($name.EndsWith('.jpg')) {
    $parameters = New-Object System.Drawing.Imaging.EncoderParameters 1
    $parameters.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 88L
    $target.Save($path, $jpeg, $parameters)
  } else { $target.Save($path, [System.Drawing.Imaging.ImageFormat]::Png) }
  $target.Dispose()
  Write-Output ("{0}  {1}x{2}  {3} bytes" -f $name, $width, $height, (Get-Item $path).Length)
}

# Banner rows of the sheet (top y, height) measured from its separator lines; left art x 6..372, landscape x 1100..2166 (the middle holds the baked-in Polish title).
$rows = [ordered]@{ items = @(9, 86); combat = @(112, 88); transitions = @(215, 86); world = @(313, 84); keys = @(408, 88); progress = @(509, 86); extras = @(613, 88) }
# The object of each banner's left art (absolute x, width) cut out at native size as that category's tab icon (the tab shows it at about 44 px height).
$tabRects = @{ items = @(110, 160); combat = @(170, 125); transitions = @(135, 135); world = @(110, 200); keys = @(118, 180) }

$sheet = [System.Drawing.Bitmap]::FromFile($banners)
foreach ($id in @("items", "combat", "transitions", "world", "keys", "progress", "extras")) {   # (not $rows.Keys: one of the keys is named "keys")
  $y = $rows[$id][0]; $h = $rows[$id][1]
  Save-Crop $sheet @(6, $y, 366, $h) 366 $h "category-headers/$id-artwork.jpg"
  Save-Crop $sheet @(1100, $y, 1066, $h) 1066 $h "category-headers/$id-backdrop.jpg"
  if ($tabRects.ContainsKey($id)) { Save-Crop $sheet @($tabRects[$id][0], $y, $tabRects[$id][1], $h) $tabRects[$id][1] $h "tab-icons/$id.png" }
}
Save-Crop $sheet @(1100, 312, 1066, 86) 1600 129 'decor/header-ruins-moon.jpg'
Save-Crop $sheet @(14, 613, 250, 88) 500 176 'decor/soul-flowers.jpg'
Save-Crop $sheet @(1500, 509, 666, 86) 1332 172 'decor/summary-ruins.jpg'
$sheet.Dispose()

$full = [System.Drawing.Bitmap]::FromFile($mockup)
Save-Crop $full @(1346, 66, 62, 62) 96 96 'tab-icons/extras.png'   # the Dodatki tab icon of the mockup (the settings cog)
$full.Dispose()

$art = [System.Drawing.Bitmap]::FromFile($icon)
$out = Join-Path $desktop 'assets/branding'
Save-Crop $art @(170, 10, 480, 780) 288 468 'brand-bonfire-sword.jpg'
$art.Dispose()
