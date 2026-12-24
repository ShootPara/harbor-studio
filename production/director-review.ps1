# Produce review material from one chosen MP4. Never changes a project or an approval.
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Movie,
  [int[]]$ContactFrame=@(),
  [string]$Destination=(Get-Location).Path
)
$ErrorActionPreference='Stop'
$source=Get-Item -LiteralPath $Movie
if($source.PSIsContainer -or $source.Extension -ne '.mp4'){throw 'Select a rendered MP4'}
$parent=Get-Item -LiteralPath $Destination
if(-not $parent.PSIsContainer){throw 'Select an existing output directory'}
$meta=(& ffprobe -v error -select_streams v:0 -show_entries stream=avg_frame_rate,nb_frames,width,height -of json $source.FullName) -join "`n" |ConvertFrom-Json
if($LASTEXITCODE -ne 0 -or $meta.streams.Count -ne 1){throw 'Could not inspect the movie'}
$video=$meta.streams[0]
$rate=$video.avg_frame_rate.Split('/')
$fps=[double]$rate[0]/[double]$rate[1]
$count=[int]$video.nb_frames
if($fps -le 0 -or $count -lt 1){throw 'Movie frame count or rate is unavailable'}
foreach($frame in $ContactFrame){
  if($frame -lt 0 -or $frame -ge $count){throw "Contact frame $frame is outside this movie"}
}
$out=New-Item -ItemType Directory -Path (Join-Path $parent.FullName ('Review-'+[guid]::NewGuid()))
function Export-ReviewItem([string]$Name,[string[]]$Options){
  & ffmpeg -nostdin -loglevel error -n -i $source.FullName @Options (Join-Path $out.FullName $Name)
  if($LASTEXITCODE -ne 0){throw "Could not decode $Name. Keep the original movie for inspection."}
}
$sheetRate=(24*$fps/$count).ToString('R',[System.Globalization.CultureInfo]::InvariantCulture)
Export-ReviewItem 'shots.jpg' @('-vf',"fps=$sheetRate,scale=320:-2,tile=4x6",'-frames:v','1','-q:v','2')
Export-ReviewItem 'mix.wav' @('-map','0:a:0','-ar','48000','-ac','2','-c:a','pcm_s16le')
Export-ReviewItem 'last.png' @('-vf',("select=eq(n\,"+($count-1)+')'),'-frames:v','1')
foreach($frame in ($ContactFrame|Sort-Object -Unique)){
  $start=[math]::Max(0,$frame-[int]$fps)
  $end=[math]::Min($count,$frame+[int]$fps+1)
  $ss=($start/$fps).ToString('R',[System.Globalization.CultureInfo]::InvariantCulture)
  $duration=(($end-$start)/$fps).ToString('R',[System.Globalization.CultureInfo]::InvariantCulture)
  Export-ReviewItem "contact-$frame.mp4" @('-ss',$ss,'-t',$duration,'-vf','scale=960:-2','-c:v','libx264','-crf','16','-c:a','aac','-movflags','+faststart')
  $lo=[math]::Max(0,$frame-4)
  $hi=[math]::Min($count-1,$frame+4)
  Export-ReviewItem "frames-$frame.jpg" @('-vf',"select=between(n\,$lo\,$hi),scale=384:-2,tile=3x3",'-frames:v','1','-q:v','2')
}
[ordered]@{sha256=(Get-FileHash -LiteralPath $source.FullName).Hash;frames=$count;rate=$video.avg_frame_rate;contacts=$ContactFrame} |
  ConvertTo-Json |Set-Content -LiteralPath (Join-Path $out.FullName 'review.json') -Encoding utf8
$out.FullName
