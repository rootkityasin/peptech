import { adminFetch } from "../../../../lib/sdk"
import {
  Badge,
  Button,
  Container,
  Drawer,
  Heading,
  Input,
  Label,
  Switch,
  Table,
  Text,
  Toaster,
  toast,
} from "@medusajs/ui"
import { useEffect, useState } from "react"

export interface PackageFormatProfile {
  packageFormatIdentifier: string
  label: string
  weightInGrams: number
  dimensions: {
    heightInMms: number
    widthInMms: number
    depthInMms: number
  }
  maxWeightInGrams: number
  maxDimensions: {
    lengthInMms: number
    widthInMms: number
    depthInMms: number
  }
  isDefault: boolean
}

const PackagingProfilesPage = () => {
  const [formats, setFormats] = useState<PackageFormatProfile[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [editing, setEditing] = useState<PackageFormatProfile | null>(null)

  const [weight, setWeight] = useState(240)
  const [height, setHeight] = useState(80)
  const [width, setWidth] = useState(160)
  const [depth, setDepth] = useState(220)
  const [isDefault, setIsDefault] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  const loadFormats = async () => {
    setIsLoading(true)
    try {
      const res = await adminFetch("/admin/custom/packaging-profiles")
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to load Royal Mail package formats.")
      }
      setFormats(Array.isArray(data?.formats) ? data.formats : [])
    } catch (err: any) {
      toast.error("Failed to load package formats", {
        description: err?.message || "Could not retrieve saved package configurations.",
      })
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    void loadFormats()
  }, [])

  const openConfigure = (fmt: PackageFormatProfile) => {
    setEditing(fmt)
    setWeight(fmt.weightInGrams)
    setHeight(fmt.dimensions.heightInMms)
    setWidth(fmt.dimensions.widthInMms)
    setDepth(fmt.dimensions.depthInMms)
    setIsDefault(fmt.isDefault)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing) return
    setIsSaving(true)

    try {
      const res = await adminFetch("/admin/custom/packaging-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageFormatIdentifier: editing.packageFormatIdentifier,
          weightInGrams: Number(weight),
          dimensions: {
            heightInMms: Number(height),
            widthInMms: Number(width),
            depthInMms: Number(depth),
          },
          isDefault,
        }),
      })

      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to save package format.")
      }

      setFormats(Array.isArray(data?.formats) ? data.formats : [])
      setEditing(null)
      toast.success("Package format saved", {
        description: `Updated preset weight and dimensions for ${editing.label}.`,
      })
    } catch (err: any) {
      toast.error("Save failed", {
        description: err?.message || "Invalid dimensions or weight for this Royal Mail format.",
      })
    } finally {
      setIsSaving(false)
    }
  }

  const handleResetFormat = async (fmt: PackageFormatProfile) => {
    setIsSaving(true)
    try {
      const res = await adminFetch(
        `/admin/custom/packaging-profiles?packageFormatIdentifier=${encodeURIComponent(fmt.packageFormatIdentifier)}`,
        { method: "DELETE" }
      )
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data?.message || "Failed to reset package format.")
      }
      setFormats(Array.isArray(data?.formats) ? data.formats : [])
      toast.success("Reset to Royal Mail baseline", {
        description: `${fmt.label} dimensions and weight restored.`,
      })
    } catch (err: any) {
      toast.error("Reset failed", { description: err?.message })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-y-4">
      <Toaster />
      <Container className="divide-y p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <div className="flex flex-col gap-y-1">
            <Heading level="h1">Packaging Profiles</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Each Packaging Profile corresponds to a Royal Mail Package Format with your configured dimensions and gross weight.
            </Text>
          </div>
          <Button
            size="small"
            variant="secondary"
            disabled={isLoading || isSaving}
            onClick={() => void loadFormats()}
          >
            {isLoading ? "Loading..." : "Refresh"}
          </Button>
        </div>

        {isLoading ? (
          <div className="px-6 py-8 text-center">
            <Text size="small" className="text-ui-fg-subtle">
              Loading Royal Mail package formats...
            </Text>
          </div>
        ) : (
          <Table>
            <Table.Header>
              <Table.Row>
                <Table.HeaderCell>Packaging Profile (Format)</Table.HeaderCell>
                <Table.HeaderCell>API Identifier</Table.HeaderCell>
                <Table.HeaderCell>Configured Weight</Table.HeaderCell>
                <Table.HeaderCell>Configured Dimensions (H × W × D)</Table.HeaderCell>
                <Table.HeaderCell>Royal Mail Max Limit</Table.HeaderCell>
                <Table.HeaderCell className="text-right">Actions</Table.HeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {formats.map((fmt) => (
                <Table.Row key={fmt.packageFormatIdentifier}>
                  <Table.Cell>
                    <div className="flex items-center gap-x-2">
                      <Text size="small" weight="plus">
                        {fmt.label}
                      </Text>
                      {fmt.isDefault && (
                        <Badge color="green" size="2xsmall">
                          Default
                        </Badge>
                      )}
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <Badge size="2xsmall" color="grey">
                      {fmt.packageFormatIdentifier}
                    </Badge>
                  </Table.Cell>
                  <Table.Cell>
                    <Text size="small">{fmt.weightInGrams} g</Text>
                  </Table.Cell>
                  <Table.Cell>
                    <Text size="small">
                      {fmt.dimensions.heightInMms} × {fmt.dimensions.widthInMms} ×{" "}
                      {fmt.dimensions.depthInMms} mm
                    </Text>
                  </Table.Cell>
                  <Table.Cell>
                    <Text size="small" className="text-ui-fg-subtle">
                      ≤ {fmt.maxWeightInGrams.toLocaleString()} g •{" "}
                      {fmt.maxDimensions.lengthInMms} × {fmt.maxDimensions.widthInMms} ×{" "}
                      {fmt.maxDimensions.depthInMms} mm
                    </Text>
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    <div className="flex items-center justify-end gap-x-2">
                      <Button
                        size="small"
                        variant="secondary"
                        disabled={isSaving}
                        onClick={() => openConfigure(fmt)}
                      >
                        Configure
                      </Button>
                      <Button
                        size="small"
                        variant="transparent"
                        disabled={isSaving}
                        onClick={() => void handleResetFormat(fmt)}
                      >
                        Reset
                      </Button>
                    </div>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table>
        )}
      </Container>

      <Drawer open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <Drawer.Content className="flex flex-col">
          <Drawer.Header>
            <Drawer.Title asChild>
              <Heading>Configure {editing?.label}</Heading>
            </Drawer.Title>
            <Drawer.Description asChild>
              <Text size="small" className="text-ui-fg-subtle">
                Royal Mail identifier: {editing?.packageFormatIdentifier} • Max{" "}
                {editing?.maxWeightInGrams.toLocaleString()} g (
                {editing?.maxDimensions.lengthInMms} × {editing?.maxDimensions.widthInMms} ×{" "}
                {editing?.maxDimensions.depthInMms} mm)
              </Text>
            </Drawer.Description>
          </Drawer.Header>

          <form onSubmit={handleSave} className="flex flex-1 flex-col justify-between overflow-y-auto">
            <Drawer.Body className="flex flex-1 flex-col gap-y-4 p-6 overflow-y-auto">
              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">
                  Package Format Label
                </Label>
                <Input value={editing?.label || ""} disabled />
              </div>

              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">
                  Preset Gross Weight (grams)
                </Label>
                <Input
                  type="number"
                  min={1}
                  max={editing?.maxWeightInGrams || 30000}
                  value={weight}
                  onChange={(e) => setWeight(parseInt(e.target.value, 10) || 0)}
                  required
                />
              </div>

              <div className="flex flex-col gap-y-2">
                <Label size="small" weight="plus">
                  Preset Outer Dimensions (H × W × D mm)
                </Label>
                <div className="grid grid-cols-3 gap-2">
                  <div className="flex flex-col gap-y-1">
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      Height (mm)
                    </Text>
                    <Input
                      type="number"
                      min={1}
                      value={height}
                      onChange={(e) => setHeight(parseInt(e.target.value, 10) || 0)}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-y-1">
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      Width (mm)
                    </Text>
                    <Input
                      type="number"
                      min={1}
                      value={width}
                      onChange={(e) => setWidth(parseInt(e.target.value, 10) || 0)}
                      required
                    />
                  </div>
                  <div className="flex flex-col gap-y-1">
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      Depth (mm)
                    </Text>
                    <Input
                      type="number"
                      min={1}
                      value={depth}
                      onChange={(e) => setDepth(parseInt(e.target.value, 10) || 0)}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-md border border-ui-border-base bg-ui-bg-subtle p-3">
                <div className="flex flex-col gap-y-0.5">
                  <Label htmlFor="default-format-switch" size="small" weight="plus">
                    Default Package Format
                  </Label>
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    Pre-select {editing?.label} automatically when opening fulfillment.
                  </Text>
                </div>
                <Switch
                  id="default-format-switch"
                  checked={isDefault}
                  onCheckedChange={setIsDefault}
                />
              </div>
            </Drawer.Body>

            <Drawer.Footer>
              <Drawer.Close asChild>
                <Button variant="secondary" size="small" type="button">
                  Cancel
                </Button>
              </Drawer.Close>
              <Button variant="primary" size="small" type="submit" isLoading={isSaving}>
                Save Preset
              </Button>
            </Drawer.Footer>
          </form>
        </Drawer.Content>
      </Drawer>
    </div>
  )
}

export default PackagingProfilesPage
